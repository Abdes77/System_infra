// Checks of track TIMPS2, written by the planning agent. No builder or reviewer edits this file
// (autobuild/RULES.md, builder rule 11); every step of the plan protects it.
// Run as `node autobuild/steps/timps2-gate.mjs <command>`: exits 1 with one line per problem, else 0.
//
//   run <id>          one whole `pnpm verify` to its end, after `prepare`; started detached, as an agent's last
//                     command. Runs never overlap: the lock is held by every process of a run, so one that lost
//                     its starter still holds it. A tree that already has a passed run is not run again.
//                     Order 1263: only the steps of WHOLE run everything; any other step runs typecheck, lint, check
//                     and all tests of the packages changed since the last whole green run and of those that use them
//   verify <id>       waits while a run lives, then judges: a passed whole run of exactly the files of now. Writes the
//                     line `Verify: …` into the report. First check of every gate, so that nothing runs beside a run
//   prepare           closed test tenants deleted (local databases only), `vacuum analyze`, tenants before and after
//   beside <file>...  `pnpm test <files>` beside one lane of typecheck, lint, check, as `pnpm verify` runs them
//   report <id> <label>...  the report holds a line starting with each label
//   red <group>... [list <id>]  with INTAKE_CASES=all every test of the groups (`case`, `matrix`, `mark`) fails, for the
//                     reason its step takes away, none skipped; every other test of the two files passes. `list` writes
//                     the titles into the report of the step
//   green <group>...  without the switch both files pass whole, and every title S01's report lists for the groups is
//                     there and passes, or a later report names it on a line `- was: <title>`
//   mounted           none of this track's cases waits any more
//   fences            what no step of this track may touch or make
//   baseline <id>     `verify`, then writes tools/test/count-baseline.json anew from the run (the first check of S07)
//   owed              the lines of autobuild/FABLE_OWED.md
//   deleted           the branch deletes no file of main
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const root = resolve(new URL('../..', import.meta.url).pathname);
const [cmd, ...rest] = process.argv.slice(2);
const bad = [];
const at = (rel) => join(root, rel);
const read = (rel) => (existsSync(at(rel)) ? readFileSync(at(rel), 'utf8') : '');
const json = (rel) => {
  try {
    return JSON.parse(read(rel));
  } catch {
    return null;
  }
};
const run = (file, args, opts = {}) =>
  spawnSync(file, args, { cwd: root, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, ...opts });
const git = (args, opts = {}) => {
  const r = run('git', args, opts);
  if (r.status !== 0) throw new Error(`git ${args[0]} failed: ${String(r.stderr).trim()}`);
  return r.stdout.trim();
};
const lines = (text) => text.split('\n').filter(Boolean);
const last = (r, n = 800) => (r.stderr || r.stdout || '').trim().slice(-n);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const idOf = (id) => {
  if (!/^TIMPS2S\d\d[a-z]?$/.test(id ?? '')) throw new Error(`not a step of this track: ${id}`);
  return id;
};
const reportOf = (id) => `autobuild/reports/${id}.md`;

const DIR = '.tmp/timps2';
const SUITE = 'packages/server/test/isolation/intake.test.ts';
const MATRIX = 'packages/permissions/test/matrix/part-40-undo.test.ts';
const BASELINE = 'tools/test/count-baseline.json';
/** What a test of each group says while its code is missing: no other failure counts as expected. */
const EXPECTED = {
  case: [/^TIMPS2 case \d+:/, /the owner's own intake\.undo\.(start|kept)/],
  matrix: [/^TIMPS2 matrix:/, /the owner's own intake\.undo\.(start|kept)/],
  mark: [/^TIMPS2 mark:/, /is still quiet/],
};

// ---------- the tree ----------

/** The two documents of this track that a test reads, and the tests: run by `verify` when only they changed. */
const READ_DOCS = ['docs/ARCHITECTURE.md', 'docs/HOWTO.md'];
const DOC_TESTS = [
  'packages/api-contract/test/contract.test.ts',
  'packages/server/test/assistant/rules.test.ts',
  'packages/server-admin/test/tenant-access/logged.test.ts',
];
/** What the steps write after or during a run and no test reads (the first two of READ_DOCS aside). */
const NOT_IN_TREE = ['autobuild', ...READ_DOCS, 'docs/BUILD_REPORT.md', 'docs/DECISIONS.md', 'docs/KPI_LOG.md', 'docs/acceptance', BASELINE];

/** The hash of the files as they are now, committed or not; ignored files are not in it. */
function treeOf(paths) {
  mkdirSync(at(DIR), { recursive: true });
  const index = at(`${DIR}/index-${process.pid}`);
  const env = { ...process.env, GIT_INDEX_FILE: index };
  try {
    git(['read-tree', '--empty'], { env });
    git(['add', '-A', '--', ...paths], { env });
    return git(['write-tree'], { env });
  } finally {
    rmSync(index, { force: true });
    rmSync(`${index}.lock`, { force: true });
  }
}
const treeNow = () => treeOf(['.', ...NOT_IN_TREE.map((p) => `:(exclude)${p}`)]);
const docsNow = () => treeOf(READ_DOCS.filter((f) => existsSync(at(f))));

// ---------- whole runs ----------

/** When process `pid` started, in clock ticks since the machine did; null when it is not there or is a zombie. */
function startOf(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const after = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    return after[0] === 'Z' || after[0] === 'X' ? null : after[19];
  } catch {
    return null;
  }
}
const register = (id, pid = process.pid) => {
  mkdirSync(at(DIR), { recursive: true });
  writeFileSync(at(`${DIR}/run-${pid}.json`), JSON.stringify({ id, pid, start: startOf(pid), at: new Date().toISOString() }));
};
/** The process came to its end by itself: a note that is left stands for one that was killed. */
const signOff = (pid = process.pid) => rmSync(at(`${DIR}/run-${pid}.json`), { force: true });
/** The processes of runs that live, and the notes of those that died. */
function runsNow() {
  const live = [];
  const died = [];
  if (!existsSync(at(DIR))) return { live, died };
  for (const f of readdirSync(at(DIR)).filter((name) => /^run-\d+\.json$/.test(name))) {
    const note = json(`${DIR}/${f}`);
    if (!note) continue;
    if (note.start !== null && startOf(note.pid) === note.start) live.push(note);
    else died.push({ ...note, f });
  }
  return { live, died };
}
/** The run of this tree, if there was one that came to its end. */
const resultOf = (tree) => json(`${DIR}/${tree}.json`);
const passed = (tree, r = resultOf(tree)) => r !== null && r.exit === 0 && r.after === tree;

/** Order 1263: every third step, the acceptance and the closing (one step here) run the whole verify. */
const WHOLE = ['TIMPS2S02b', 'TIMPS2S05', 'TIMPS2S07'];
/** A run of packages does not stand for a whole one. */
const enough = (id, r) => !(WHOLE.includes(id) && r?.packages);

/**
 * The folders of the packages that changed since the newest whole green run, and of all that use them, directly or
 * not. Null means the whole verify: a step of WHOLE, no such run, or a change outside of `packages` and `apps`.
 */
function packagesFor(id, tree) {
  if (WHOLE.includes(id)) return null;
  const green = readdirSync(at(DIR)).filter((f) => /^[0-9a-f]{40}\.json$/.test(f)).map((f) => json(`${DIR}/${f}`))
    .filter((r) => r && !r.packages && passed(r.tree, r) && run('git', ['cat-file', '-e', r.tree]).status === 0)
    .sort((a, b) => a.at.localeCompare(b.at)).at(-1);
  if (!green) return null;
  const changed = lines(git(['-c', 'core.quotePath=false', 'diff', '--name-only', '--no-renames', green.tree, tree]));
  const known = new Map();
  for (const side of ['packages', 'apps']) for (const name of readdirSync(at(side))) {
    const j = json(`${side}/${name}/package.json`);
    if (j) known.set(j.name, { dir: `${side}/${name}`, uses: Object.keys({ ...j.dependencies, ...j.devDependencies, ...j.peerDependencies, ...j.optionalDependencies }) });
  }
  const taken = new Set();
  for (const f of changed) {
    const owner = [...known].find(([, p]) => f.startsWith(`${p.dir}/`));
    if (!owner || f === `${owner[1].dir}/package.json`) return null;
    taken.add(owner[0]);
  }
  if (taken.size === 0) return null;
  for (let size = 0; size !== taken.size; ) {
    size = taken.size;
    for (const [name, p] of known) if (p.uses.some((u) => taken.has(u))) taken.add(name);
  }
  return [...taken].map((name) => known.get(name).dir).sort();
}

/** typecheck, lint and check in one lane, beside it the tests of these folders, as `pnpm verify` runs all of them. */
async function verifyPackages(id, dirs, fd) {
  mkdirSync(at('.tmp/verify'), { recursive: true });
  rmSync(at('.tmp/verify/vitest.json'), { force: true });
  const step = (args) =>
    new Promise((done) => {
      const child = spawn(args[0], args.slice(1), { cwd: root, stdio: ['ignore', fd, fd] });
      if (child.pid) register(id, child.pid);
      child.on('error', () => done('not started'));
      child.on('close', (code, signal) => {
        signOff(child.pid);
        done(code ?? signal);
      });
    });
  const lane = async () => {
    for (const args of [['pnpm', 'typecheck'], ['pnpm', 'lint'], ['pnpm', 'check']]) {
      const code = await step(args);
      if (code !== 0) return `${args.join(' ')} ended with ${code}`;
    }
    return 0;
  };
  // A filter of vitest is a part of the path: the closing slash keeps `server/` apart from `server-admin/`.
  const tests = step(['pnpm', 'test', '--reporter=default', '--reporter=json', '--outputFile.json=.tmp/verify/vitest.json', ...dirs.map((d) => `${d}/`)]);
  const [statics, tested] = await Promise.all([lane(), tests]);
  return statics !== 0 ? statics : tested;
}

function refuseBesideRun() {
  const { live } = runsNow();
  if (live.length > 0) throw new Error(`a whole verify is at work (${live[0].id}, process ${live[0].pid}): nothing runs beside it`);
}

async function prepare() {
  run('pg_ctlcluster', ['16', 'main', 'start']);
  // On a fresh machine the test database has no tables yet.
  const ensured = run('node', ['tools/db/ensure.mjs']);
  if (ensured.status !== 0) throw new Error(`tools/db/ensure.mjs ended with ${ensured.status}: ${last(ensured)}`);
  const { psql } = await import(new URL('../../tools/db/lib.mjs', import.meta.url).href);
  const tenants = () => psql('select count(*) from platform.tenants', { db: 'erp_test' });
  const before = tenants();
  const prune = run('pnpm', ['exec', 'tsx', 'tools/db/prune-test-tenants.mjs', '--all']);
  if (prune.status !== 0) throw new Error(`prune-test-tenants ended with ${prune.status}: ${last(prune)}`);
  psql('vacuum analyze', { db: 'erp_test' });
  const line = `tenants ${before} before, ${tenants()} after`;
  console.log(line);
  return line;
}

/** The part of `run` that holds the lock. */
async function whole(id) {
  register(id);
  const tree = treeNow();
  if (passed(tree) && enough(id, resultOf(tree))) {
    console.log(`this tree passed a ${resultOf(tree).packages ? 'run of its packages' : 'whole run'} already (${resultOf(tree).id}): not run again`);
    return;
  }
  const docs = docsNow();
  const packages = packagesFor(id, tree);
  console.log(packages ? `packages: ${packages.join(', ')}` : 'the whole verify');
  const log = `${DIR}/${tree}.log`;
  const copy = `${DIR}/${tree}.vitest.json`;
  rmSync(at(`${DIR}/${tree}.json`), { force: true });
  rmSync(at(copy), { force: true });
  const result = { id, tree, docs, log, copy, at: new Date().toISOString(), exit: null, ...(packages ? { packages } : {}) };
  try {
    result.tenants = await prepare();
    const started = Date.now();
    const fd = openSync(at(log), 'w');
    if (packages) result.exit = await verifyPackages(id, packages, fd);
    else result.exit = await new Promise((done) => {
      const child = spawn('pnpm', ['verify'], { cwd: root, stdio: ['ignore', fd, fd] });
      if (child.pid) register(id, child.pid);
      child.on('error', () => done('not started'));
      child.on('close', (code, signal) => {
        signOff(child.pid);
        done(code ?? signal);
      });
    });
    result.seconds = Math.round((Date.now() - started) / 1000);
    if (existsSync(at('.tmp/verify/vitest.json'))) copyFileSync(at('.tmp/verify/vitest.json'), at(copy));
  } catch (error) {
    result.exit = `none: ${error.message}`;
  }
  result.after = treeNow();
  writeFileSync(at(`${DIR}/${tree}.json`), JSON.stringify(result, null, 2));
  console.log(`exit ${result.exit} in ${result.seconds ?? 0} s`);
  if (result.exit !== 0) bad.push(`${packages ? 'the run of the packages' : 'the whole verify'} ended with ${result.exit}: see ${log}`);
}

/** No test of the baseline is lost, renamed, newly skipped or failed. */
function compared(result) {
  if (!existsSync(at(result.copy))) {
    bad.push(`${result.copy} is missing: the run left no report of its tests`);
    return;
  }
  let base = BASELINE;
  if (result.packages) {
    // The part of the baseline that this run had to hold.
    const all = json(BASELINE);
    const files = Object.fromEntries(Object.entries(all?.files ?? {}).filter(([f]) => result.packages.some((d) => f.startsWith(`${d}/`))));
    const sum = (key) => Object.values(files).reduce((n, f) => n + f[key], 0);
    if (Object.keys(files).length === 0) {
      bad.push(`${BASELINE} has no test of ${result.packages.join(', ')}`);
      return;
    }
    base = `${DIR}/baseline-part.json`;
    writeFileSync(at(base), JSON.stringify({ ...all, files, tests: sum('tests'), skipped: sum('skipped') }));
  }
  const r = run('node', ['tools/test/count.mjs', '--compare', base, result.copy]);
  if (r.status !== 0) bad.push(`not a whole run (tools/test/count.mjs --compare): ${last(r, 3000)}`);
}

async function judge(id) {
  let told = false;
  for (;;) {
    const { live } = runsNow();
    if (live.length === 0) break;
    if (!told) console.log(`waiting for the run of ${live[0].id} (process ${live[0].pid})`);
    told = true;
    await sleep(2000);
  }
  const { died } = runsNow();
  const tree = treeNow();
  const result = resultOf(tree);
  if (!result) {
    const others = readdirSync(at(DIR)).filter((f) => /^[0-9a-f]{40}\.json$/.test(f)).map((f) => json(`${DIR}/${f}`)).filter(Boolean);
    const newest = others.sort((a, b) => a.at.localeCompare(b.at)).at(-1);
    bad.push(
      `no whole run of these files: \`timps2-gate.mjs run ${id}\` was not the last command${newest ? `; the newest run (${newest.id}, ${newest.at}) was of other files, so something changed after or during it` : ''}`,
    );
    if (died.length > 0) bad.push(`a run of ${died[0].id} began at ${died[0].at} and died without a result (see ${DIR}/start-${died[0].id}.log)`);
  } else if (!enough(id, result)) bad.push(`${id} needs the whole verify, and these files passed only a run of their packages`);
  else if (result.exit !== 0) bad.push(`the ${result.packages ? 'run' : 'whole run'} of these files ended with ${result.exit}: see ${result.log}`);
  else if (result.after !== tree) bad.push('files changed while the whole run was at work: it proves neither the old nor the new ones');
  else compared(result);
  for (const d of died) rmSync(at(`${DIR}/${d.f}`), { force: true });
  if (bad.length > 0) return null;
  if (docsNow() !== result.docs) {
    console.log('a document changed since the run: the tests that read it');
    const t = run('pnpm', ['test', ...DOC_TESTS], { stdio: 'inherit' });
    if (t.status !== 0) bad.push('a test that reads the documents fails');
  }
  const line = `Verify: ${result.packages ? `packages ${result.packages.join(', ')} (order 1263): ` : ''}exit 0 in ${result.seconds} s (${result.tenants}; run of ${result.id}, tree ${tree.slice(0, 12)})`;
  console.log(line);
  console.log(`report of its tests: ${result.copy}`);
  const text = read(reportOf(id));
  if (text && bad.length === 0) {
    const kept = text.split('\n').filter((l) => !/^Verify: /.test(l));
    // The first line of a report is its status: the reading goes below it.
    kept.splice(1, 0, '', line);
    writeFileSync(at(reportOf(id)), kept.join('\n').replace(/\n{3,}/g, '\n\n'));
  }
  return result;
}

// ---------- tests ----------

/** The two files with the attack cases; every test with its state and messages. */
function testsOf(name, env = {}) {
  refuseBesideRun();
  const files = [SUITE, MATRIX];
  mkdirSync(at(DIR), { recursive: true });
  const out = `${DIR}/${name}.json`;
  rmSync(at(out), { force: true });
  const all = { ...process.env, ...env };
  if (!env.INTAKE_CASES) delete all.INTAKE_CASES;
  const r = run('pnpm', ['exec', 'vitest', 'run', ...files, '--reporter=json', `--outputFile=${out}`], { env: all });
  const report = json(out);
  if (!report) {
    bad.push(`${files.join(', ')} gave no report: ${last(r)}`);
    return [];
  }
  const { testResults = [] } = report;
  for (const f of files) {
    const mine = testResults.find((t) => String(t.name).replaceAll('\\', '/').endsWith(f));
    if (!mine || (mine.assertionResults ?? []).length === 0) bad.push(`${f} ran no test${mine?.message ? `: ${mine.message.slice(0, 400)}` : ''}`);
  }
  return testResults.flatMap((t) => t.assertionResults ?? []);
}
const groupsOf = (names) => {
  if (names.length === 0 || names.some((g) => !EXPECTED[g])) throw new Error(`name groups of ${Object.keys(EXPECTED).join(', ')}`);
  return names;
};
const LIST = ['<!-- expected red, written by timps2-gate.mjs -->', '<!-- end -->'];

// ---------- commands ----------

const commands = {
  prepare: async () => {
    refuseBesideRun();
    await prepare();
  },
  run: async ([id]) => {
    register(idOf(id));
    // `flock` gives the lock to every process of the run: it is free when the last of them has ended.
    const r = spawnSync('flock', [at(`${DIR}/lock`), process.execPath, SELF, '_whole', id], { cwd: root, stdio: 'inherit' });
    if (r.status !== 0) bad.push(`the run ended with ${r.status ?? r.signal ?? r.error?.message}`);
  },
  _whole: ([id]) => whole(idOf(id)),
  verify: ([id]) => judge(idOf(id)),
  beside: async (files) => {
    refuseBesideRun();
    if (files.length === 0) throw new Error('beside: name the test files');
    mkdirSync(at(DIR), { recursive: true });
    const log = `${DIR}/static.log`;
    const fd = openSync(at(log), 'w');
    const step = (args, stdio) =>
      new Promise((done) => {
        const child = spawn(args[0], args.slice(1), { cwd: root, stdio });
        child.on('error', () => done(127));
        child.on('close', (code) => done(code ?? 1));
      });
    const lane = async () => {
      for (const phase of ['typecheck', 'lint', 'check'])
        if ((await step(['node', 'tools/verify.mjs', '--only', phase], ['ignore', fd, fd])) !== 0) return phase;
      return null;
    };
    const [failed, tests] = await Promise.all([lane(), step(['pnpm', 'test', ...files], ['ignore', 'inherit', 'inherit'])]);
    if (tests !== 0) bad.push(`pnpm test ended with ${tests}`);
    if (failed) bad.push(`${read(log).slice(-6000)}\n${failed} failed (${log})`);
  },
  report: ([id, ...labels]) => {
    const text = `\n${read(reportOf(idOf(id)))}`;
    for (const label of labels) if (!text.includes(`\n${label}`)) bad.push(`${reportOf(id)} lacks a line starting "${label}"`);
  },
  red: (args) => {
    const cut = args.indexOf('list');
    const groups = groupsOf(cut < 0 ? args : args.slice(0, cut));
    const seen = Object.fromEntries(groups.map((g) => [g, []]));
    for (const t of testsOf('red', { INTAKE_CASES: 'all' })) {
      const group = groups.find((g) => EXPECTED[g][0].test(t.title));
      if (!group) {
        if (t.status !== 'passed') bad.push(`${t.status}, and not one that waits: ${t.fullName}`);
        continue;
      }
      seen[group].push(t.title);
      if (t.status !== 'failed') bad.push(`${t.status}, not failed, before its step is built, so it proves nothing: ${t.title}`);
      else if (!EXPECTED[group][1].test((t.failureMessages ?? []).join('\n')))
        bad.push(`failed for another reason than the missing code: ${t.title}: ${String(t.failureMessages?.[0]).slice(0, 300)}`);
    }
    for (const [group, titles] of Object.entries(seen)) {
      if (titles.length === 0) bad.push(`no test of the group "${group}" ran`);
      if (new Set(titles).size !== titles.length) bad.push(`two tests of the group "${group}" have one title`);
      console.log(`expected red, ${group}: ${titles.length}`);
    }
    if (seen.case) for (const n of [1, 5, 12, 13]) if (!seen.case.some((t) => t.startsWith(`TIMPS2 case ${n}:`))) bad.push(`no test "TIMPS2 case ${n}:"`);
    const id = cut < 0 ? null : idOf(args[cut + 1]);
    if (id && read(reportOf(id)) && bad.length === 0) {
      const text = read(reportOf(id));
      const from = text.indexOf(LIST[0]);
      const rest = from < 0 ? text : text.slice(0, from) + text.slice(text.indexOf(LIST[1], from) + LIST[1].length);
      const list = Object.values(seen).flat().map((t) => `- ${t}`);
      writeFileSync(at(reportOf(id)), `${rest.trimEnd()}\n\n${[LIST[0], ...list, LIST[1]].join('\n')}\n`);
    }
  },
  green: (args) => {
    const groups = groupsOf(args);
    const text = read(reportOf('TIMPS2S01'));
    const from = text.indexOf(LIST[0]);
    const listed = from < 0 ? [] : lines(text.slice(from, text.indexOf(LIST[1], from))).filter((l) => l.startsWith('- ')).map((l) => l.slice(2));
    if (listed.length === 0) bad.push(`${reportOf('TIMPS2S01')} lists no titles (\`red … list TIMPS2S01\`)`);
    const later = existsSync(at('autobuild/reports')) ? readdirSync(at('autobuild/reports')).filter((f) => /^TIMPS2S/.test(f)).map((f) => `\n${read(`autobuild/reports/${f}`)}\n`) : [];
    const tests = testsOf('green');
    for (const t of tests) if (t.status !== 'passed') bad.push(`${t.status}: ${t.fullName}`);
    const passing = new Set(tests.filter((t) => t.status === 'passed').map((t) => t.title));
    for (const group of groups) {
      const [title] = EXPECTED[group];
      if (![...passing].some((t) => title.test(t))) bad.push(`no passing test of the group "${group}" without the switch`);
      for (const t of listed.filter((l) => title.test(l)))
        if (!passing.has(t) && !later.some((r) => r.includes(`\n- was: ${t}\n`))) bad.push(`listed by S01 and gone, with no line "- was: …" in a report: ${t}`);
    }
    if (groups.includes('case')) {
      const has = (start) => [...passing].some((t) => t.startsWith(start));
      for (const n of [1, 5, 12, 13]) if (!has(`TIMPS2 case ${n}:`)) bad.push(`no passing test "TIMPS2 case ${n}:"`);
      for (const path of ['intake.undo.start', 'intake.undo.kept']) if (!has(`TIMPS1 case 1: ${path} `)) bad.push(`every-procedure.ts ran no case 1 for ${path}`);
      if (!has('TIMPS1 case 16: intake.undo.start ')) bad.push('every-procedure.ts ran no case 16 for intake.undo.start');
    }
  },
  mounted: () => {
    if (read(MATRIX).includes('INTAKE_CASES')) bad.push(`${MATRIX} still has the switch INTAKE_CASES`);
    const waiting = /WAITING[^=\n]*=\s*(?:new Set\()?\[([^\]]*)\]/.exec(read(SUITE));
    const names = waiting ? [...waiting[1].matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1]) : [];
    for (const n of names) if (/^undo/.test(n)) bad.push(`${SUITE}: "${n}" still waits`);
    // Another track may use the same switch for cases of its own.
    if (names.length === 0) for (const f of [SUITE, '.env.example']) if (read(f).includes('INTAKE_CASES')) bad.push(`${f} still has the switch INTAKE_CASES, and nothing waits`);
    for (const f of ['undo.ts', 'undo-mark.ts']) if (!read(SUITE).includes(`./intake-cases/${f}`)) bad.push(`intake-cases/${f} is not mounted`);
  },
  fences: () => {
    const base = git(['merge-base', 'origin/main', 'HEAD']);
    const since = (...paths) => [
      ...lines(git(['diff', '--name-status', '--no-renames', base, '--', ...paths])),
      ...lines(git(['ls-files', '--others', '--exclude-standard', '--', ...paths])).map((f) => `A\t${f}`),
    ].map((l) => l.split('\t'));
    // This track adds one migration, 4007, the index on the ledger (4008 is TIMPS's); it changes none that is in main.
    const migrations = since('packages/db/migrations');
    if (migrations.length > 1) bad.push(`more than one migration: ${migrations.map((m) => m[1]).join(', ')}`);
    for (const [state, f] of migrations) {
      if (state !== 'A') bad.push(`a migration of main was changed: ${state} ${f}`);
      else if (f !== 'packages/db/migrations/tenant/4007_intake_writes_record.sql') bad.push(`not a migration of this track: ${f}`);
    }
    if (existsSync(at('packages/db/migrations/tenant')) && readdirSync(at('packages/db/migrations/tenant')).filter((n) => n.startsWith('4007_')).length > 1) bad.push('two migrations have the number 4007, which is this track\'s');
    // Nothing of the load, the preview or the changes run: other tracks'.
    for (const [state, f] of since('packages/server/src/intake/load.ts', 'packages/server/src/intake/preview.ts')) bad.push(`track TIMPS's: ${state} ${f}`);
    const others = ['packages/intake', 'packages/intake-files', 'packages/server/src/intake/sources', 'packages/server/src/intake/documents', 'packages/jobs', 'apps', 'autobuild/UI_DEFERRED.md'];
    for (const [state, f] of since(...others)) bad.push(`not this track's to change: ${state} ${f}`);
    // A new test file shares its worker, or starts and ends with fresh modules (vitest.config.ts decides which).
    const fresh = since('packages').filter(([state, f]) => state === 'A' && /\.test\.ts$/.test(f) && !/\.slow\.test\.ts$/.test(f)).map(([, f]) => f);
    const alone = fresh.filter((f) => !/^packages\/(server\/test\/(isolation|permissions|security)|permissions\/test)\//.test(f));
    if (alone.length > 0) {
      const ask = `import(process.argv[1]).then((m) => console.log('REASONS' + JSON.stringify(process.argv.slice(2).map((f) => m.nodeIsolationReasons(f).filter((why) => m.FRESH_MODULE_REASONS.includes(why))))))`;
      const r = run('pnpm', ['exec', 'tsx', '-e', ask, at('vitest.config.ts'), ...alone]);
      const reasons = /^REASONS(.*)$/m.exec(r.stdout ?? '');
      if (!reasons) throw new Error(`vitest.config.ts gave no answer: ${last(r)}`);
      for (const [i, why] of JSON.parse(reasons[1]).entries()) {
        const f = alone[i];
        if (why.length > 0) bad.push(`${f} ${why.join(', ')}: it needs the block "This file shares its worker" (packages/server/test/intake/collect-job.test.ts; for process.env with \`envBefore\`, as in packages/server-admin/test/restore/auth.test.ts)`);
      }
    }
  },
  baseline: async ([id]) => {
    const result = await judge(idOf(id));
    if (!result) return;
    const total = (rel) => `${json(rel)?.tests}`;
    const before = total(BASELINE);
    const r = run('node', ['tools/test/count.mjs', '--write', BASELINE, result.copy]);
    if (r.status !== 0) bad.push(last(r));
    else console.log(`tests in the baseline: ${before} before, ${total(BASELINE)} now`);
  },
  owed: () => {
    if (!/^(- TIMPS2 TIMPS2S06: |\| TIMPS2 \| TIMPS2S06 \|)/m.test(read('autobuild/FABLE_OWED.md'))) bad.push('autobuild/FABLE_OWED.md has no line for TIMPS2S06');
  },
  deleted: () => {
    for (const l of lines(git(['diff', '--name-status', '--no-renames', '--diff-filter=D', 'origin/main...HEAD', '--', '.', ':!autobuild/archive', ':!autobuild/specs/TIMPS2']))) bad.push(l);
  },
};

try {
  if (!Object.hasOwn(commands, cmd ?? '')) throw new Error(`unknown command ${cmd}`);
  await commands[cmd](rest);
} catch (error) {
  bad.push(error.message);
}
signOff();
if (bad.length) {
  console.error(bad.join('\n'));
  process.exit(1);
}
console.log(`timps2-gate ${cmd}: ok`);
process.exit(0);
