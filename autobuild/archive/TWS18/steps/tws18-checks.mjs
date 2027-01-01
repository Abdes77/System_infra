// The checks of track TWS18 that no command of the repository makes. Plain Node, run from the repository.
//   verify <id>              runs one full `pnpm verify` to its end and writes autobuild/reports/<id>.verify.json
//   verified <id>            that record is green, belongs to the tree as it is now, and a report quotes its seconds
//   tests <path> <file...>   vitest on <path>: every named file passed at least one case, nothing failed or skipped
//   says <id> <text...>      the report of the step has a line starting with each text and going on after it
//   scope                    nothing outside the track's paths changed since the track left main; what a merge
//                            of others brought (TWS7, the design) is theirs as long as it is as they wrote it
//   probes <file>            since the last commit only that file of probes, autobuild/ and docs/ changed
//   findings <id>            the report of the review <id> has the agreed form, its answers and findings fit
//   repaired <id> <by>       the report of <by> answers every finding of <id>; who reviewed the repair is recorded
//   merged <TWS7 step>       the reviewed commit of that step was merged, and what the next step needs of it is there
//   ticket                   ticket.ts lies where it belongs: in @erp/site once its folder for the browser is there
//                            (TWS7S09), and then its test runs too
//   kept                     no case of the door's and the pictures' tests as TWS18S06 left them is gone
//   kpi <id>                 autobuild/kpi.json holds a passing reading of <id>, docs/KPI_LOG.md a row by this track
//   load                     the reading of KWS9 holds (d) and (e) at their full size and on target
//   docs                     the documents of TWS18S15, and no line of others lost since the last merge
import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const START = '869ea4c4d81716812603a96ee5150bb897d3442c'; // the commit the track started from
/** Merged into the track before TWS18S08: the repaired design (order 41) and TWS7 up to TWS7S08. */
const MERGED = ['80a8b29c97a68b146eaa5e7c8c3344fdbb321f92', '7a283f8b61caa398a02a87c0e4eee7f4a336d1c4'];
const TMP = '.tmp/tws18';
const bad = [];
const [mode, ...args] = process.argv.slice(2);
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const report = (id) => read(`autobuild/reports/${id}.md`);
const git = (...a) => {
  const r = spawnSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0) bad.push(`git ${a.join(' ')}: ${r.stderr.trim()}`);
  return r.stdout.split('\n').filter(Boolean);
};
const untracked = () => git('ls-files', '--others', '--exclude-standard');
/** Where the track left main: by origin/main when this clone has it, else the commit it started from. */
function base() {
  const r = spawnSync('git', ['merge-base', 'HEAD', 'origin/main'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : START;
}
/** Lines of a git command that may fail: then none. */
const quiet = (...a) => spawnSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 }).stdout.split('\n').filter(Boolean);
const isAncestor = (a, b) => spawnSync('git', ['merge-base', '--is-ancestor', a, b]).status === 0;
/** What was merged into the track: MERGED, and every merged side that does not hold the track's own first step. */
function others() {
  const first = quiet('log', '--format=%H', '--grep=^TWS18S01: ').at(-1);
  const sides = quiet('log', '--first-parent', '--merges', '--format=%P', `${START}..HEAD`)
    .flatMap((line) => line.split(' ').slice(1))
    .filter((side) => !first || !isAncestor(first, side));
  return [...new Set([...MERGED.filter((c) => isAncestor(c, 'HEAD')), ...sides])];
}
/** The file as it is now, as a git blob id; null when it is not there. */
const blobOf = (f) => (existsSync(f) ? (quiet('hash-object', '--', f)[0] ?? null) : null);
const blobAt = (commit, f) => quiet('rev-parse', '--verify', '--quiet', `${commit}:${f}`)[0] ?? null;
/** The content of the working tree without autobuild/ and docs/, as a git tree id: no times, no history. */
function treeOf() {
  mkdirSync(TMP, { recursive: true });
  const index = `${process.cwd()}/${TMP}/index-${process.pid}`;
  const env = { ...process.env, GIT_INDEX_FILE: index };
  rmSync(index, { force: true });
  const add = spawnSync('git', ['add', '-A', '--', ':(top)', ':(top,exclude)autobuild', ':(top,exclude)docs'], { env, encoding: 'utf8' });
  const tree = spawnSync('git', ['write-tree'], { env, encoding: 'utf8' });
  rmSync(index, { force: true });
  if (add.status !== 0 || tree.status !== 0) throw new Error(`tree: ${add.stderr}${tree.stderr}`);
  return tree.stdout.trim();
}
const recordOf = (id) => `autobuild/reports/${id}.verify.json`;
const findingsOf = (text) =>
  [...text.matchAll(/^### (TWS18-F\d+) (MUST|SHOULD|NOTE) \S.*$/gm)].map((m) => ({ id: m[1], weight: m[2] }));
/** `Reviewed by: <model>, <effort>` in a report; Opus in place of Fable needs its row in the list. */
function reviewedBy(text, id) {
  const model = /^Reviewed by:.*\b(fable|opus)\b/im.exec(text)?.[1]?.toLowerCase();
  if (!model) bad.push(`${id}: no line "Reviewed by: <model>, <effort>" naming fable or opus`);
  if (model === 'opus' && !new RegExp(`^\\|.*\\b${id}\\b.*\\|`, 'm').test(read('autobuild/FABLE_OWED.md'))) {
    bad.push(`${id} was reviewed on opus, and autobuild/FABLE_OWED.md has no row naming ${id}`);
  }
}
function vitest(path, files) {
  mkdirSync(TMP, { recursive: true });
  const out = `${TMP}/tests-${process.pid}.json`;
  const run = spawnSync('pnpm', ['test', path, '--reporter=default', '--reporter=json', `--outputFile.json=${out}`], { stdio: 'inherit' });
  if (run.status !== 0) bad.push(`pnpm test ${path} exited with ${run.status}`);
  if (!existsSync(out)) return void bad.push('no test report');
  const got = JSON.parse(readFileSync(out, 'utf8'));
  rmSync(out);
  if (got.numFailedTests || got.numFailedTestSuites) bad.push('failed tests');
  if (got.numPendingTests || got.numTodoTests) bad.push('skipped or todo tests');
  for (const f of files) {
    const hit = got.testResults.find((r) => r.name.endsWith(`/${f}`));
    if (!hit?.assertionResults.some((a) => a.status === 'passed')) bad.push(`no passing case in ${f}`);
  }
}

const modes = {
  verify([id]) {
    if (!id) return void bad.push('verify needs a step id');
    mkdirSync(TMP, { recursive: true });
    mkdirSync('autobuild/reports', { recursive: true });
    rmSync(recordOf(id), { force: true });
    rmSync('.tmp/verify/vitest.json', { force: true });
    const log = openSync(`${TMP}/${id}.log`, 'w');
    spawnSync('pg_ctlcluster', ['16', 'main', 'start']);
    const tree = treeOf();
    const t0 = Date.now();
    const exit = spawnSync('pnpm', ['verify'], { stdio: ['ignore', log, log] }).status ?? 1;
    closeSync(log);
    const seconds = Math.round((Date.now() - t0) / 1000);
    const still = treeOf() === tree;
    const t = JSON.parse(read('.tmp/verify/vitest.json') || '{}');
    const record = { step: id, tree, exit, seconds, treeUnchangedWhileRunning: still, passed: t.numPassedTests ?? null, failed: t.numFailedTests ?? null };
    writeFileSync(recordOf(id), `${JSON.stringify(record, null, 2)}\n`);
    console.log(`Verify: exit ${exit} in ${seconds} s`);
    if (exit !== 0) bad.push(`pnpm verify exited with ${exit}: ${TMP}/${id}.log`);
    if (!still) bad.push('the tree changed while verify ran: run it again');
  },
  verified([id]) {
    const r = JSON.parse(read(recordOf(id)) || 'null');
    if (!r) return void bad.push(`no ${recordOf(id)}: run "node autobuild/steps/tws18-checks.mjs verify ${id}"`);
    if (r.exit !== 0 || r.failed !== 0 || !(r.passed > 0) || !r.treeUnchangedWhileRunning) bad.push(`${recordOf(id)} is not a green run`);
    if (r.tree !== treeOf()) bad.push('files outside autobuild/ and docs/ are not those the full verify ran on: run it again');
    const line = `Verify: exit 0 in ${r.seconds} s`;
    const said = `${report(id)}\n${report(`${id}.review`)}`.split('\n').some((l) => l.startsWith(line));
    if (!said) bad.push(`no report of ${id} has the line "${line}"`);
  },
  tests([path, ...files]) {
    vitest(path, files);
  },
  says([id, ...texts]) {
    const lines = report(id).split('\n');
    for (const t of texts) {
      if (!lines.some((l) => l.startsWith(t) && l.length > t.length + 1)) bad.push(`${id}: no line starting with "${t}"`);
    }
  },
  scope() {
    const own = [
      /^autobuild\//,
      /^docs\/(DECISIONS|HOWTO|ARCHITECTURE|BUILD_REPORT|KPI_LOG|HUMAN_TODO|THREAT_MODEL|contracts\/tenancy)\.md$/,
      /^docs\/acceptance\/suites\.json$/,
      /^(THIRD_PARTY\.md|\.env\.example|pnpm-workspace\.yaml|pnpm-lock\.yaml|vitest\.config\.ts)$/,
      /^tools\/checks\/pins\.mjs$/,
      /^tools\/build\/(functions\.mjs|test\/picture-worker\.test\.ts)$/,
      // TWS7's from its merge on: then it has to be as TWS7 wrote it.
      ...(existsSync('packages/site/package.json') ? [] : [/^tools\/kpi\/sites\.mjs$/]),
      /^tools\/kpi\/sites\/kws9/,
      /^tools\/kpi\/test\/kws9[^/]*\.test\.ts$/,
      /^packages\/server\/package\.json$/,
      /^packages\/server\/(src|test)\/(sites\/door|images)\//,
      /^packages\/server\/test\/isolation\/sites-door\.test\.ts$/,
      /^packages\/site\/(package\.json|(src\/client|test)\/ticket(\.test)?\.ts)$/,
      // The door's own table: 4578 and 4579 are the track's numbers and there are no others.
      /^packages\/db\/migrations\/platform\/(4578|4579)_door_[a-z0-9_]+\.sql$/,
      /^packages\/db\/src\/(contract|platform-api|index|schema\/platform)\.ts$/,
      /^packages\/db\/test\/(client-role\.extras\.json|door-marks[a-z-]*\.test\.ts)$/,
      /^packages\/server\/src\/cron\.ts$/,
      /^packages\/server\/test\/(isolation-inputs\/platform-api|isolation\/client-functions\.test)\.ts$/,
      /^tools\/contract-frozen\.json$/,
    ];
    const from = base();
    const changed = new Set([...git('diff', '--name-only', '--no-renames', from), ...untracked()]);
    const theirs = others();
    for (const f of changed) {
      if (own.some((re) => re.test(f)) || theirs.some((c) => blobAt(c, f) === blobOf(f))) continue;
      bad.push(`outside the track: ${f}`);
    }
    // Lists and contracts of all: the track adds to them.
    const lists = ['packages/server/src/cron.ts', 'docs/contracts/tenancy.md', 'packages/db/src/contract.ts', 'packages/db/src/schema/platform.ts'];
    for (const line of git('diff', '--numstat', from, '--', ...lists)) {
      const [, gone, file] = line.split('\t');
      if (gone !== '0' && !theirs.some((c) => blobAt(c, file) === blobOf(file))) bad.push(`${file}: ${gone} lines removed or changed, only added ones are the track's`);
    }
    // vitest.config.ts: only entries (with their comments) of ALONE_FILES for the picture tests.
    for (const l of git('diff', '-U0', from, '--', 'vitest.config.ts')) {
      if (/^(diff|index|---|\+\+\+|@@)/.test(l)) continue;
      if (!/^\+\s*(\/\/.*|'packages\/server\/test\/images\/[\w.-]+':|(?:'packages\/server\/test\/images\/[\w.-]+': )?'[^']+',)$/.test(l)) bad.push(`vitest.config.ts: only ALONE_FILES entries of the picture tests: ${l}`);
    }
  },
  probes([file]) {
    if (!file) return void bad.push('probes needs the file of the probes');
    if (!existsSync(file)) bad.push(`missing: ${file}`);
    const own = [/^autobuild\//, /^docs\//];
    for (const f of new Set([...git('diff', '--name-only', '--no-renames', 'HEAD'), ...untracked()])) {
      if (f !== file && !own.some((re) => re.test(f))) bad.push(`the review changed ${f}`);
    }
  },
  findings([id]) {
    if (!id) return void bad.push('findings needs the id of the review');
    const text = report(id);
    const list = findingsOf(text);
    const ids = new Set(list.map((f) => f.id));
    if (ids.size !== list.length) bad.push('a finding id is used twice');
    const said = /^Findings: (\d+)\s*$/m.exec(text)?.[1];
    if (Number(said ?? Number.NaN) !== list.length) bad.push(`"Findings: ${said ?? '?'}" but ${list.length} headings "### TWS18-F<n> MUST|SHOULD|NOTE <title>"`);
    const named = new Set();
    for (let n = 1; n <= 10; n++) {
      const line = new RegExp(`^P${n}: (holds\\b|finding\\b).*$`, 'm').exec(text);
      const refs = line?.[0].match(/TWS18-F\d+/g) ?? [];
      if (!line || (line[1] === 'finding' && refs.length === 0)) bad.push(`no answer "P${n}: holds" or "P${n}: finding TWS18-F<n>"`);
      if (line?.[1] === 'finding') for (const r of refs) named.add(r);
    }
    for (const r of named) if (!ids.has(r)) bad.push(`${r} is named by an answer and has no heading`);
    for (const r of ids) if (!named.has(r)) bad.push(`${r} is named by no answer`);
    reviewedBy(text, id);
  },
  repaired([id, by]) {
    if (!id || !by) return void bad.push('repaired needs the id of the review and that of the repair');
    const text = report(by);
    const list = findingsOf(report(id));
    if (list.length === 0) bad.push(`${id} has no findings: this step should have been taken out of the plan (PLAN_REVIEW.md)`);
    for (const f of list) {
      const how = new RegExp(`^${f.id}: (repaired|declined|noted)\\b.{10,}$`, 'm').exec(text)?.[1];
      if (!how) bad.push(`${f.id} (${f.weight}) has no line "${f.id}: repaired|declined|noted <how>"`);
      else if (f.weight === 'MUST' && how !== 'repaired') bad.push(`${f.id} is a MUST and is ${how}`);
      else if (f.weight === 'SHOULD' && how === 'noted') bad.push(`${f.id} is a SHOULD: repaired, or declined with the reason`);
    }
    if (existsSync(`autobuild/reports/${by}.review.md`)) reviewedBy(report(`${by}.review`), by);
  },
  merged([id]) {
    const needs = { TWS7S08: ['packages/site/package.json', 'packages/site/src/changes.ts', 'tools/kpi/sites/lib.mjs'], TWS7S09: ['packages/site/src/client/modules.ts', 'tools/checks/site-script.mjs'] }[id];
    if (!needs) return void bad.push('merged knows TWS7S08 and TWS7S09');
    if (quiet('log', '--format=%H', '-1', `--grep=^${id}: review`).length === 0) bad.push(`the commit "${id}: review" is not in this branch: the orchestrating session merges it (PLAN_REVIEW.md)`);
    for (const f of needs) if (!existsSync(f)) bad.push(`missing: ${f}`);
  },
  ticket() {
    const site = existsSync('packages/site/src/client/modules.ts');
    const here = 'packages/server/src/sites/door/browser/ticket.ts';
    const there = 'packages/site/src/client/ticket.ts';
    const [want, not] = site ? [there, here] : [here, there];
    if (!existsSync(want)) bad.push(`missing: ${want}`);
    if (existsSync(not)) bad.push(`must not exist now: ${not}`);
    if (site) vitest('packages/site/test/ticket.test.ts', ['ticket.test.ts']);
  },
  kept() {
    const from = quiet('log', '--format=%H', '-1', '--grep=^TWS18S06: ')[0];
    if (!from) return void bad.push('no commit of TWS18S06 to compare with');
    const cases = (text) => (text.match(/^\s*it(\.each)?\(/gm) ?? []).length;
    const claims = (text) => (text.match(/\bexpect\(/g) ?? []).length;
    const titles = (text) => [...text.matchAll(/\bit\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)].map((m) => m[2]);
    const files = quiet('ls-tree', '-r', '--name-only', from, 'packages/server/test/sites/door', 'packages/server/test/images', 'packages/server/test/isolation/sites-door.test.ts');
    let compared = 0;
    for (const f of files.filter((name) => name.endsWith('.test.ts'))) {
      const then = spawnSync('git', ['show', `${from}:${f}`], { encoding: 'utf8', maxBuffer: 1 << 28 }).stdout;
      const now = read(f);
      compared += 1;
      if (cases(now) < cases(then)) bad.push(`${f}: ${cases(now)} cases, ${cases(then)} before the rebuild`);
      if (claims(now) < claims(then)) bad.push(`${f}: ${claims(now)} expectations, ${claims(then)} before the rebuild`);
      // The probes of the first independent review: every one stays, under its name.
      if (!f.endsWith('/review.test.ts')) continue;
      const names = new Set(titles(now));
      for (const t of titles(then)) if (!names.has(t)) bad.push(`${f}: the probe "${t}" is gone`);
    }
    if (compared < 10) bad.push(`only ${compared} test files to compare with, there were 12`);
  },
  load() {
    const reading = JSON.parse(read('autobuild/kpi.json') || '{}').KWS9;
    if (reading?.pass !== true) bad.push('autobuild/kpi.json: KWS9 is not a pass');
    const { double, load } = reading?.value ?? {};
    if (double !== 0) bad.push(`KWS9 (d): value.double is ${double}, not 0`);
    if (!load || typeof load !== 'object') return void bad.push('KWS9 (e): no value.load');
    const least = { seconds: 600, sent: 120_000, perSecond: 200, addresses: 100_000, sites: 100, marks: 120_000, signIns: 3_000 };
    const most = { askRatio: 1.05, enterRatio: 1.05, authRows: 0, expiredLeft: 999 };
    for (const [name, n] of Object.entries(least)) if (!(load[name] >= n)) bad.push(`KWS9 (e): ${name} is ${load[name]}, at least ${n}`);
    for (const [name, n] of Object.entries(most)) if (!(typeof load[name] === 'number' && load[name] <= n)) bad.push(`KWS9 (e): ${name} is ${load[name]}, at most ${n}`);
  },
  kpi([id]) {
    if (JSON.parse(read('autobuild/kpi.json') || '{}')[id]?.pass !== true) bad.push(`autobuild/kpi.json: ${id} is not a pass`);
    if (!new RegExp(`^\\|[^|]*\\| TWS18S\\d+[a-z]? \\| ${id} \\|`, 'm').test(read('docs/KPI_LOG.md'))) bad.push(`docs/KPI_LOG.md: no row of ${id} by this track`);
  },
  docs() {
    const need = {
      'docs/HOWTO.md': ['## Add a public endpoint to sites', '## Make a foreign picture safe', 'openDoor', 'DOOR_RULES', 'CALLER_KEEPS', 'usedBy', 'ticket.command', 'repeat', 'countDoor', 'ticketAnswer', 'doorState', 'proofAfter', 'addressTrust', 'DoorUnavailable', 'packages/site/src/client/ticket.ts', 'safePicture', 'picture_busy', 'picture_unavailable', '1 GB'],
      'docs/ARCHITECTURE.md': ['## The public door and safe pictures (track TWS18)', 'packages/server/src/sites/door/', 'packages/server/src/images/', 'platform.door_marks', 'door_count', 'door_use', 'door_clean', 'door-clean', 'packages/site/src/client/ticket.ts', '1 GB'],
      'docs/BUILD_REPORT.md': ['## Final build, track TWS18', 'KWS9', 'K4', 'order 41', '4578', 'Not verified:', 'Q45.1805', 'Deploy:'],
      'THIRD_PARTY.md': ['based in part on the work of the Independent JPEG Group'],
      '.env.example': ['SITES_SIGNING_KEY='],
    };
    for (const [file, words] of Object.entries(need)) {
      const text = read(file);
      for (const w of words) if (!text.includes(w)) bad.push(`${file} misses "${w}"`);
    }
    // What the first build said and is no longer so.
    const gone = { 'docs/HOWTO.md': ['door/browser/ticket.ts'], 'docs/ARCHITECTURE.md': ['through `countRequest`; sums', '`browser/ticket.ts` is the script'], 'docs/BUILD_REPORT.md': ['procedure, job, feature key or screen. TWS1 and TWS8', 'it adds no role, grant or procedure'] };
    for (const [file, words] of Object.entries(gone)) for (const w of words) if (read(file).includes(w)) bad.push(`${file} still says "${w}"`);
    // Lines of others: those of main and of the merged sides that the last merge kept.
    const merge = quiet('log', '--first-parent', '--merges', '--format=%H', '-1', `${START}..HEAD`)[0] ?? START;
    for (const file of ['docs/HOWTO.md', 'docs/ARCHITECTURE.md', 'docs/BUILD_REPORT.md', 'docs/DECISIONS.md', 'docs/KPI_LOG.md', 'THIRD_PARTY.md']) {
      const foreign = new Set([base(), ...others()].flatMap((c) => quiet('show', `${c}:${file}`)));
      const now = new Set(read(file).split('\n'));
      const lost = quiet('show', `${merge}:${file}`).filter((l) => l.trim() !== '' && foreign.has(l) && !now.has(l));
      if (lost.length > 0) bad.push(`${file}: ${lost.length} lines of others removed or changed, the first: ${lost[0].slice(0, 100)}`);
    }
    // Decisions are only added.
    for (const line of git('diff', '--numstat', merge, '--', 'docs/DECISIONS.md')) {
      const [, removed] = line.split('\t');
      if (removed !== '0') bad.push(`docs/DECISIONS.md: ${removed} lines removed or changed since the merge`);
    }
  },
};

if (!Object.hasOwn(modes, mode ?? '')) bad.push(`unknown mode "${mode ?? ''}"`);
else modes[mode](args);
if (bad.length) {
  console.error(`tws18-checks ${mode}: ${bad.length} problem(s)\n${bad.map((b) => `  ${b}`).join('\n')}`);
  process.exit(1);
}
console.log(`tws18-checks ${mode}: ok`);
