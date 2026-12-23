// The checks of track TWS18 that no command of the repository makes. Plain Node, run from the repository.
//   verify <id>              runs one full `pnpm verify` to its end and writes autobuild/reports/<id>.verify.json
//   verified <id>            that record is green, belongs to the tree as it is now, and a report quotes its seconds
//   tests <path> <file...>   vitest on <path>: every named file passed at least one case, nothing failed or skipped
//   says <id> <text...>      the report of the step has a line starting with each text and going on after it
//   scope                    nothing outside the track's paths changed since the track left main
//   probes                   since the last commit only the reviewer's probes, autobuild/ and docs/ changed
//   findings                 the report of TWS18S05 has the agreed form and its answers and findings fit together
//   repaired                 the report of TWS18S05b answers every finding; who reviewed the repair is recorded
//   ticket                   ticket.ts lies where it belongs; where packages/site exists its test runs too
//   kpi <id>                 autobuild/kpi.json holds a passing reading of <id>, docs/KPI_LOG.md a row by this track
//   docs                     the documents of TWS18S06
import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const START = '869ea4c4d81716812603a96ee5150bb897d3442c'; // the commit the track started from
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
      /^docs\/(DECISIONS|HOWTO|ARCHITECTURE|BUILD_REPORT|KPI_LOG|HUMAN_TODO)\.md$/,
      /^docs\/acceptance\/suites\.json$/,
      /^(THIRD_PARTY\.md|\.env\.example|pnpm-workspace\.yaml|pnpm-lock\.yaml|vitest\.config\.ts)$/,
      /^tools\/checks\/pins\.mjs$/,
      /^tools\/build\/(functions\.mjs|test\/picture-worker\.test\.ts)$/,
      /^tools\/kpi\/sites(\.mjs$|\/kws9)/,
      /^tools\/kpi\/test\/kws9[^/]*\.test\.ts$/,
      /^packages\/server\/package\.json$/,
      /^packages\/server\/(src|test)\/(sites\/door|images)\//,
      /^packages\/server\/test\/isolation\/sites-door\.test\.ts$/,
      /^packages\/site\/(package\.json|(src\/client|test)\/ticket(\.test)?\.ts)$/,
    ];
    const from = base();
    const changed = new Set([...git('diff', '--name-only', '--no-renames', from), ...untracked()]);
    for (const f of changed) if (!own.some((re) => re.test(f))) bad.push(`outside the track: ${f}`);
    // vitest.config.ts: only entries (with their comments) of ALONE_FILES for the picture tests.
    for (const l of git('diff', '-U0', from, '--', 'vitest.config.ts')) {
      if (/^(diff|index|---|\+\+\+|@@)/.test(l)) continue;
      if (!/^\+\s*(\/\/.*|'packages\/server\/test\/images\/[\w.-]+':|(?:'packages\/server\/test\/images\/[\w.-]+': )?'[^']+',)$/.test(l)) bad.push(`vitest.config.ts: only ALONE_FILES entries of the picture tests: ${l}`);
    }
  },
  probes() {
    const own = [/^autobuild\//, /^docs\//, /^packages\/server\/test\/sites\/door\/review\.test\.ts$/];
    for (const f of new Set([...git('diff', '--name-only', '--no-renames', 'HEAD'), ...untracked()])) {
      if (!own.some((re) => re.test(f))) bad.push(`the review changed ${f}`);
    }
  },
  findings() {
    const text = report('TWS18S05');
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
    reviewedBy(text, 'TWS18S05');
  },
  repaired() {
    const text = report('TWS18S05b');
    const list = findingsOf(report('TWS18S05'));
    if (list.length === 0) bad.push('TWS18S05 has no findings: this step should have been taken out of the plan (PLAN_REVIEW.md)');
    for (const f of list) {
      const how = new RegExp(`^${f.id}: (repaired|declined|noted)\\b.{10,}$`, 'm').exec(text)?.[1];
      if (!how) bad.push(`${f.id} (${f.weight}) has no line "${f.id}: repaired|declined|noted <how>"`);
      else if (f.weight === 'MUST' && how !== 'repaired') bad.push(`${f.id} is a MUST and is ${how}`);
      else if (f.weight === 'SHOULD' && how === 'noted') bad.push(`${f.id} is a SHOULD: repaired, or declined with the reason`);
    }
    if (existsSync('autobuild/reports/TWS18S05b.review.md')) reviewedBy(report('TWS18S05b.review'), 'TWS18S05b');
  },
  ticket() {
    const site = existsSync('packages/site/package.json');
    const here = 'packages/server/src/sites/door/browser/ticket.ts';
    const there = 'packages/site/src/client/ticket.ts';
    const [want, not] = site ? [there, here] : [here, there];
    if (!existsSync(want)) bad.push(`missing: ${want}`);
    if (existsSync(not)) bad.push(`must not exist now: ${not}`);
    if (site) vitest('packages/site/test/ticket.test.ts', ['ticket.test.ts']);
  },
  kpi([id]) {
    if (JSON.parse(read('autobuild/kpi.json') || '{}')[id]?.pass !== true) bad.push(`autobuild/kpi.json: ${id} is not a pass`);
    if (!new RegExp(`^\\|[^|]*\\| TWS18S\\d+[a-z]? \\| ${id} \\|`, 'm').test(read('docs/KPI_LOG.md'))) bad.push(`docs/KPI_LOG.md: no row of ${id} by this track`);
  },
  docs() {
    const need = {
      'docs/HOWTO.md': ['## Add a public endpoint to sites', '## Make a foreign picture safe', 'openDoor', 'claimCommand', 'site.sending', 'key_reused', 'askAgain', 'ticketAnswer', 'doorState', 'proofAfter', 'safePicture', 'picture_busy', '1 GB'],
      'docs/ARCHITECTURE.md': ['## The public door and safe pictures (track TWS18)', 'packages/server/src/sites/door/', 'packages/server/src/images/', '1 GB'],
      'docs/BUILD_REPORT.md': ['## Final build, track TWS18', 'KWS9', 'Not verified:', 'Q45.1805', 'Deploy:'],
      'THIRD_PARTY.md': ['based in part on the work of the Independent JPEG Group'],
      '.env.example': ['SITES_SIGNING_KEY='],
    };
    for (const [file, words] of Object.entries(need)) {
      const text = read(file);
      for (const w of words) if (!text.includes(w)) bad.push(`${file} misses "${w}"`);
    }
    for (const line of git('diff', '--numstat', base(), '--', 'docs/HOWTO.md', 'docs/ARCHITECTURE.md', 'docs/BUILD_REPORT.md', 'docs/DECISIONS.md', 'docs/KPI_LOG.md', 'THIRD_PARTY.md')) {
      const [, gone, file] = line.split('\t');
      if (gone !== '0') bad.push(`${file}: ${gone} lines of others removed or changed`);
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
