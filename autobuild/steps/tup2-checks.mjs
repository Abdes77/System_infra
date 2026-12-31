// Checks of track TUP2, written with the plan (from those of TUP1 and TUP5). Each prints what is wrong and exits 1, or one ok line.
//
//   node autobuild/steps/tup2-checks.mjs lines <step id> <start>...   the report has a line with each start
//   node autobuild/steps/tup2-checks.mjs shared <step id>             the report says which whole run holds it, and does not claim one
//   node autobuild/steps/tup2-checks.mjs reviewed <step id>           passes before the review; after it the review must have run the
//                                                                     tests, planted faults and followed the callers
//   node autobuild/steps/tup2-checks.mjs reviewed --control <id>...   the reviews of these steps are there and good
//   node autobuild/steps/tup2-checks.mjs cases <test file> <name>=<n>...  the cases "<name> 1: ..." to "<name> <n>: ..." ran and passed
//                                                                     (`<name>:=<n>`: at least n that start so), and none failed or was skipped
//   node autobuild/steps/tup2-checks.mjs readings [<step id>] <KPI id>...  autobuild/kpi.json holds a passing reading of each; with a step
//                                                                     id it passes before that step's review, which the measures follow
//   node autobuild/steps/tup2-checks.mjs whole <group> <step id>      the gate of that step: after its review the proof of the group's whole
//                                                                     run must be there and green; starts nothing, waits for nothing
//   node autobuild/steps/tup2-checks.mjs owed                         the independent review ran on the strongest tier, or stands in FABLE_OWED.md
//   node autobuild/steps/tup2-checks.mjs docs                         the documents of the last step
//
// Of the track session, never of a builder or a reviewer (autobuild/steps/TUP2-TRACK.md says when). A group has the name of the step that
// closes it: see GROUPS.
//   node autobuild/steps/tup2-checks.mjs remote <group>               reads GitHub's run and writes autobuild/reports/<group>.verify.md
//   node autobuild/steps/tup2-checks.mjs verify <group>               the local run, started detached; writes the same file
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const [cmd, ...args] = process.argv.slice(2);
/** The commit of `main` the track starts from. */
const START = 'ac70546eec';

const bad = [];
const fail = (line) => bad.push(line);
const stop = (line) => {
  console.error(`tup2 ${cmd}: ${line}`);
  process.exit(1);
};
const finish = (line) => {
  if (bad.length > 0) stop(`failed:\n${bad.map((b) => `  ${b}`).join('\n')}`);
  console.log(`tup2 ${cmd}: ${line}`);
};
const at = (path) => join(root, path);
const read = (path) => (existsSync(at(path)) ? readFileSync(at(path), 'utf8') : '');
const run = (bin, a, more = {}) => spawnSync(bin, a, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...more });
const git = (...a) => {
  const r = run('git', a);
  return r.status === 0 ? r.stdout : stop(`git ${a[0]} failed: ${r.stderr}`);
};
const names = (text) => text.split('\0').map((p) => p.trim()).filter(Boolean);
const stepArg = (id) => (/^TUP2S\d\d[a-z]?$/.test(id ?? '') ? id : stop('usage: <step id> such as TUP2S02'));
const reportOf = (id) => `autobuild/reports/${id}.md`;
const reviewOf = (id) => `autobuild/reports/${id}.review.md`;
const sha = (body) => createHash('sha256').update(body).digest('hex');

/** Whether the step is still in its build phase: no review was written and none is under way. */
function building(id) {
  const { current } = JSON.parse(read('autobuild/state.json') || '{}');
  return !existsSync(at(reviewOf(id))) && !(current?.id === id && current?.phase === 'review');
}

const untracked = (...paths) => names(git('ls-files', '--others', '--exclude-standard', '-z', '--', ...paths));

// ---------- reports, reviews, cases ----------

function lines() {
  const id = stepArg(args[0]);
  const report = read(reportOf(id)).split('\n');
  for (const want of args.slice(1)) {
    const line = report.find((l) => l.startsWith(want));
    if (!line) fail(`${reportOf(id)} has no line starting "${want}" (no bullet, no bold)`);
    else if (line.slice(want.length).trim() === '') fail(`${reportOf(id)}: "${want}" says nothing on its line`);
  }
  finish(`${args.length - 1} line(s) in the report of ${id}`);
}

/** The report names the whole run its commit waits for, in one exact line, and claims none of its own. */
function shared() {
  const id = stepArg(args[0]);
  const group = Object.entries(GROUPS).find(([, g]) => g.steps.includes(id.slice(0, 7)))?.[0];
  const want = `Verify: shared run of ${group}, not run yet`;
  const said = read(reportOf(id)).split('\n').filter((l) => /^Verify:/.test(l));
  if (said.length !== 1 || said[0] !== want) fail(`${reportOf(id)}: want exactly one line "${want}", found ${JSON.stringify(said)}`);
  finish(`${id} waits for the whole run of ${group} and says so`);
}

/** What a review's report lacks: it says what it ran, planted, followed and read. */
const lacks = (report) =>
  ['Ran:', 'Planted:', 'Callers:', 'Read:'].filter((label) => (report.split('\n').find((l) => l.startsWith(label)) ?? '').slice(label.length).trim().length < 20);

function reviewed() {
  const control = args[0] === '--control';
  const ids = (control ? args.slice(1) : args.slice(0, 1)).map(stepArg);
  if (ids.length === 0) stop('usage: reviewed <step id>, or reviewed --control <step id>...');
  if (!control && building(ids[0])) return finish(`${ids[0]} has no review yet (its build phase)`);
  const state = JSON.parse(read('autobuild/state.json') || '{}');
  for (const id of ids) {
    if (control && state.steps?.[id]?.review === 'dropped') fail(`${id}: its review was dropped after three tries (autobuild/state.json)`);
    if (read(reviewOf(id)).trim() === '') fail(`${reviewOf(id)} is missing or empty`);
    else for (const label of lacks(read(reviewOf(id)))) fail(`${reviewOf(id)}: no line starting "${label}" that says something: a review that ran nothing is no review`);
  }
  finish(`${ids.join(' ')} reviewed by an agent that ran tests, planted faults and followed the callers`);
}

/** Runs a test file: its cases, and what is wrong with them. `<name>=<n>`: "<name> 1: .." to "<name> <n>: .."; `<name>:=<n>`: at least n that start so. */
function casesOf(file, wanted) {
  mkdirSync(at('.tmp'), { recursive: true });
  const out = `.tmp/tup2-cases-${process.pid}.json`;
  const r = run('pnpm', ['exec', 'vitest', 'run', file, '--reporter=json', `--outputFile=${out}`], { env: { ...process.env, ERP_CONTRACT: '1' } });
  if (!existsSync(at(out))) stop(`no report from vitest:\n${(r.stdout + r.stderr).slice(-2000)}`);
  const all = (JSON.parse(read(out)).testResults ?? []).flatMap((f) => f.assertionResults ?? []);
  rmSync(at(out), { force: true });
  const wrong = all.filter((a) => a.status !== 'passed').map((a) => `${a.status}: ${a.title}`);
  if (all.length === 0 || r.status !== 0) wrong.push(`vitest exited ${r.status} with ${all.length} case(s)`);
  const passed = (start) => all.filter((a) => a.status === 'passed' && a.title.startsWith(start)).length;
  for (const w of wanted) {
    const [name, n] = [w.slice(0, w.lastIndexOf('=')), Number(w.slice(w.lastIndexOf('=') + 1))];
    if (name.endsWith(':')) {
      if (passed(name) < n) wrong.push(`${passed(name)} passing case(s) "${name} ..", want ${n}`);
    } else for (let i = 1; i <= n; i++) if (passed(`${name} ${i}: `) === 0) wrong.push(`no passing case "${name} ${i}: ..."`);
  }
  return { all, wrong };
}

function cases() {
  const [file, ...wanted] = args;
  if (!file || wanted.length === 0 || wanted.some((w) => !/^.+=\d+$/.test(w))) stop('usage: cases <test file> <name>=<n>...');
  const { all, wrong } = casesOf(file, wanted);
  for (const w of wrong) fail(w);
  finish(`${all.length} cases of ${file} passed; ${wanted.join(', ')}`);
}

// ---------- the whole run ----------

/** What the whole run does not judge and what the measurements write. */
const NOT_SOURCE = [/^\.tmp/, /^autobuild\//, /^docs\/(KPI_LOG|DECISIONS)\.md$/, /^docs\/acceptance\//];
/** One hash of every source file: of the working tree, committed or not, or of a commit. Links are left out. */
function treeHash(commit = null, skip = NOT_SOURCE) {
  const source = (p) => !skip.some((re) => re.test(p));
  let blobs;
  if (commit) blobs = names(git('ls-tree', '-r', '-z', commit)).flatMap((l) => (l.startsWith('120000') ? [] : [[l.split('\t')[1], l.split('\t')[0].split(' ')[2]]])).filter(([p]) => source(p));
  else {
    const links = new Set(names(git('ls-files', '-s', '-z')).filter((l) => l.startsWith('120000')).map((l) => l.split('\t')[1]));
    const paths = [...new Set(names(git('ls-files', '-z', '--cached', '--others', '--exclude-standard')))].filter((p) => source(p) && !links.has(p) && existsSync(at(p)));
    const r = run('git', ['hash-object', '--stdin-paths'], { input: `${paths.join('\n')}\n` });
    if (r.status !== 0) stop(`git hash-object failed: ${r.stderr}`);
    const ids = r.stdout.trim().split('\n');
    blobs = paths.map((p, i) => [p, ids[i]]);
  }
  return sha(blobs.map(([p, id]) => `${p}\0${id}\n`).sort().join('')).slice(0, 16);
}

/**
 * The groups of steps that share one whole run, by the step that closes them. `commits`: the subjects of the group's own
 * commits; a repair of the group is a commit of the same form (TUP2S06a: ..). `local`: what stands in for GitHub's run.
 */
const VERIFY = ['Verify', 'pnpm verify'];
const GROUPS = {
  TUP2S02: { of: 'TUP2S01 and TUP2S02', steps: ['TUP2S01', 'TUP2S02'], commits: /^TUP2S0[12][a-z]?: /, local: [VERIFY] },
  TUP2S04: { of: 'TUP2S03 and TUP2S04', steps: ['TUP2S03', 'TUP2S04'], commits: /^TUP2S0[34][a-z]?: /, local: [VERIFY] },
  TUP2S06: { of: 'TUP2S05 and TUP2S06', steps: ['TUP2S05', 'TUP2S06'], commits: /^TUP2S0[56][a-z]?: /, local: [VERIFY] },
  TUP2S08: { of: 'TUP2S07 and TUP2S08', steps: ['TUP2S07', 'TUP2S08'], commits: /^TUP2S0[78][a-z]?: /, local: [VERIFY] },
  TUP2S10: { of: 'the whole track on the merged main', steps: ['TUP2S09', 'TUP2S10'], commits: /^TUP2S10[a-z]?: /, local: [VERIFY, ['E2E', 'pnpm accept:run --only test:e2e --strict']], last: true },
};
const groupOf = (id) => GROUPS[id] ?? stop(`"${id}" closes no group; these do: ${Object.keys(GROUPS).join(', ')}`);
const verifyOf = (id) => `autobuild/reports/${id}.verify.md`;
const DONE = (label) => new RegExp(`^${label}: exit 0 in \\d+ s$`);
const REPO = 'Abdes77/System_infra';

/** The first-parent commits from the one that closed the group to HEAD, newest first; the last one closed it. */
function commitsOf(id) {
  const { of, commits, last } = groupOf(id);
  const { steps = {}, current } = JSON.parse(read('autobuild/state.json') || '{}');
  const closed = steps[id]?.status === 'done' || (last && current?.id === id && current?.phase === 'review');
  if (!closed) stop(`${id} is not ${last ? 'built' : 'closed'} yet (autobuild/state.json), so there is no commit that holds ${of}`);
  const all = git('log', '--first-parent', '--format=%H %s', `${START}..HEAD`).split('\n').filter(Boolean).map((l) => [l.slice(0, 40), l.slice(41)]);
  const closing = all.findIndex(([, subject]) => commits.test(subject));
  return closing < 0 ? stop(`no commit of ${of} since ${START}`) : all.slice(0, closing + 1).map(([commit]) => commit);
}

/** The jobs of .github/workflows/ci.yml, as that commit has it, that a pull request runs: a job with shards once for each. */
function wantedJobs(commit) {
  const jobs = git('show', `${commit}:.github/workflows/ci.yml`).split(/^jobs:$/m)[1]?.split(/^(?= {2}[\w-]+:$)/m) ?? [];
  const wanted = jobs.flatMap((text) => {
    const name = /^ {2}([\w-]+):$/m.exec(text)?.[1];
    if (!name || /^ {4}if: .*github\.ref == 'refs\/heads\/main'/m.test(text)) return []; // migrate, deploy: main only
    const shards = /^ {8}shard: \[([\d, ]+)\]$/m.exec(text)?.[1].split(',').map((n) => n.trim());
    return shards ? shards.map((n) => `${name} (${n})`) : [name];
  });
  for (const name of ['static', 'tests (1)', 'verify', 'browser (1)', 'second-factor', 'e2e']) if (!wanted.includes(name)) stop(`.github/workflows/ci.yml has another form than this helper reads: no job "${name}"`);
  return wanted;
}

/** The newest run of each job GitHub ran for the commit; null when GitHub does not know the commit. */
function jobsOf(commit) {
  const newest = new Map();
  for (let page = 1, seen = 0; ; page += 1) {
    const r = run('gh', ['api', `repos/${REPO}/commits/${commit}/check-runs?per_page=100&page=${page}`]);
    if (r.error) stop(`gh does not start: ${r.error.message}`);
    if (r.status !== 0) return /HTTP 4(04|22)/.test(r.stderr) ? null : stop(`GitHub did not answer: ${r.stderr.trim()}`);
    const { total_count: total, check_runs: runs } = JSON.parse(r.stdout);
    for (const j of runs) if (j.app?.slug === 'github-actions' && !(newest.get(j.name)?.id > j.id)) newest.set(j.name, j);
    seen += runs.length;
    if (runs.length === 0 || seen >= total) return newest;
  }
}

/** Reads GitHub's run of the newest commit that holds the group and has one, and writes what it read. Exit 0 only when all is green. */
function remote() {
  const [id] = args;
  const { of } = groupOf(id);
  let found;
  for (const commit of commitsOf(id)) {
    const wanted = wantedJobs(commit);
    const jobs = jobsOf(commit);
    if (!jobs || !wanted.some((name) => jobs.has(name))) continue;
    found = { commit, wanted, jobs };
    break;
  }
  if (!found) stop(`GitHub ran nothing for a commit that holds ${of}: push it and open the track's draft pull request (autobuild/steps/TUP2-TRACK.md)`);
  const { commit, wanted, jobs } = found;
  const open = wanted.filter((name) => jobs.get(name)?.status !== 'completed');
  if (open.length > 0) stop(`GitHub's run of ${commit.slice(0, 10)} has not ended (${open.join(', ')}); nothing was written`);
  const said = wanted.map((name) => {
    const { conclusion, completed_at: when, details_url: url } = jobs.get(name);
    return `Job: ${name}: ${conclusion} at ${when}${conclusion === 'success' ? '' : ` ${url}`}`;
  });
  const green = said.every((l) => /: success at \S+$/.test(l));
  writeFileSync(at(verifyOf(id)), [`# Whole run of ${of}`, '', `Commit: ${commit}`, ...said, green ? 'Ended: all green' : 'Ended: not green', ''].join('\n'));
  console.log(read(verifyOf(id)));
  process.exit(green ? 0 : 1);
}

/** Runs the commands one after the other and writes `file` as it goes; what exited 0 on the same tree is not repeated. */
function runAll({ file, head, list, skip }) {
  const pid = `.tmp/${file.split('/').pop()}.pid`;
  const old = read(pid).trim();
  if (old !== '' && existsSync(`/proc/${old}/cmdline`) && readFileSync(`/proc/${old}/cmdline`, 'utf8').includes('tup2-checks')) stop(`it is under way already (process ${old})`);
  mkdirSync(at('.tmp'), { recursive: true });
  writeFileSync(at(pid), String(process.pid));
  const tree = treeHash(null, skip);
  const before = read(file).split('\n');
  const good = before.includes(`Tree: ${tree}`) ? before.filter((l) => list.some(([label]) => DONE(label).test(l))) : [];
  const said = [];
  const write = (last) => writeFileSync(at(file), [`# ${head}`, '', `Tree: ${tree}`, ...said, last, ''].join('\n'));
  let code = 0;
  for (const [label, command] of list) {
    const had = good.find((l) => DONE(label).test(l));
    if (had) {
      said.push(had);
      continue;
    }
    write(`Running: ${command}`);
    const from = Date.now();
    const log = `.tmp/tup2-${label.toLowerCase()}.log`;
    // By file, not by pipe: the output of a whole run is long.
    const status = run('bash', ['-c', `${command} > ${log} 2>&1`]).status ?? 1;
    said.push(`${label}: exit ${status} in ${Math.round((Date.now() - from) / 1000)} s`);
    if (status === 0) continue;
    code = 1;
    said.push(`  (${command}; the end of ${log} says why)`);
    if (label === 'Verify') break;
  }
  if (treeHash(null, skip) !== tree) {
    code = 1;
    said.push('Source files changed during the run: it counts for nothing.');
  }
  write(code === 0 ? 'Ended: all green' : 'Ended: not green');
  rmSync(at(pid), { force: true });
  console.log(read(file));
  process.exit(code);
}

/** The local stand-in for GitHub's run. */
function verify() {
  const [id] = args;
  const { of, local } = groupOf(id);
  runAll({ file: verifyOf(id), head: `Whole run of ${of}`, list: local, skip: NOT_SOURCE });
}

/** The check of the gate: the proof is there, green, and of code that holds the group. It starts nothing and waits for nothing. */
function whole() {
  const [id, asking] = args;
  const { of, local, last } = groupOf(id);
  if (building(stepArg(asking))) return finish(`${asking} is not reviewed yet: its last gate asks for the whole run of ${of}`);
  const todo = 'the track session gets it as autobuild/steps/TUP2-TRACK.md says, before it calls this gate';
  const text = read(verifyOf(id)).split('\n');
  if (text.join('') === '') stop(`the proof of the whole run of ${of} is missing (${verifyOf(id)}): ${todo}`);
  const red = text.filter((l) => /^Job: /.test(l) && !/: success at \S+$/.test(l)).concat(text.filter((l) => /: exit [1-9]\d* in \d+ s$/.test(l)));
  if (red.length > 0 || !text.includes('Ended: all green')) stop(`the whole run of ${of} is not green. Repair the cause with a case, name each path outside this step on a line "Also changed:":\n  ${red.join('\n  ') || 'it did not end'}`);
  const commit = text.find((l) => l.startsWith('Commit: '))?.slice(8);
  const commits = commitsOf(id);
  if (commit) {
    if (!commits.includes(commit)) stop(`${verifyOf(id)} is of commit ${commit.slice(0, 10)}, which does not hold ${of} as it is now: ${todo}`);
    for (const name of wantedJobs(commit)) if (!text.some((l) => l.startsWith(`Job: ${name}: success at `))) fail(`${verifyOf(id)} has no green job "${name}"`);
    // The last group is judged on what will be merged: beside that commit only documents may differ, which the gate checks itself.
    const later = last ? [...names(git('diff', '--name-only', '--no-renames', '-z', commit)), ...untracked('.')].filter((p) => !/^(docs|autobuild)\//.test(p)) : [];
    if (later.length > 0) fail(`changed since the run of ${commit.slice(0, 10)}: ${later.slice(0, 5).join(', ')}: ${todo}`);
  } else {
    const tree = text.find((l) => l.startsWith('Tree: '))?.slice(6);
    if (tree !== treeHash() && (last || !commits.some((c) => treeHash(c) === tree))) fail(`${verifyOf(id)} is of another source tree: ${todo}`);
    for (const [label] of local) if (!text.some((l) => DONE(label).test(l))) fail(`${verifyOf(id)}: no line "${label}: exit 0 in <n> s"`);
  }
  finish(`the whole run of ${of} is green (${commit ? `GitHub, ${commit.slice(0, 10)}` : 'on this machine'})`);
}

// ---------- readings and documents ----------

/** The hash tools/kpi/personal.mjs puts into the readings of the personal layer, asked of that file. */
async function readings() {
  const id = /^TUP2S/.test(args[0] ?? '') ? stepArg(args.shift()) : null;
  if (args.length === 0) stop('usage: readings [<step id>] <KPI id>...');
  if (id && building(id)) return finish(`${id} is not reviewed yet: the measures come after its review`);
  const { sourcesHash } = await import(at('tools/kpi/personal.mjs'));
  const all = JSON.parse(read('autobuild/kpi.json') || '{}');
  const want = `sources ${sourcesHash()}`;
  for (const id of args) {
    const reading = JSON.stringify(all[id] ?? null);
    if (all[id]?.pass !== true) fail(`${id}: no passing reading in autobuild/kpi.json (${reading.slice(0, 160)})`);
    else if (id.startsWith('KUP') && !reading.includes(want)) fail(`${id}: its reading is not of the sources as they are now ("${want}"): measure again`);
  }
  finish(`${args.join(', ')} pass`);
}

function owed() {
  const row = read('autobuild/FABLE_OWED.md').split('\n').find((l) => l.startsWith('| TUP2 | TUP2S09 '));
  const done = /^Independent review: done on the strongest tier, \d{4}-\d\d-\d\d$/m.test(read('autobuild/reports/TUP2S09.where.md'));
  if (!row && !done) fail('the track session says where the independent review ran: autobuild/reports/TUP2S09.where.md, or a row "| TUP2 | TUP2S09 (review) | ... |" in autobuild/FABLE_OWED.md (autobuild/steps/TUP2-TRACK.md)');
  if (!/^Verdict: approve/m.test(read(reviewOf('TUP2S09')))) fail(`${reviewOf('TUP2S09')}: no line "Verdict: approve"`);
  finish(done ? 'the independent review ran on the strongest tier' : 'the independent review stands in autobuild/FABLE_OWED.md');
}

function docs() {
  const section = (path, head, words) => {
    const all = read(path).split('\n');
    const from = all.findIndex((l) => l.startsWith(head));
    const level = /^#*/.exec(head)[0].length;
    const to = all.findIndex((l, i) => i > from && /^#+ /.test(l) && /^#+/.exec(l)[0].length <= level);
    const text = from < 0 ? '' : all.slice(from, to < 0 ? undefined : to).join('\n');
    if (text === '') fail(`${path} has no section "${head}"`);
    for (const w of words) if (text !== '' && !text.includes(w)) fail(`${path} "${head}" lacks "${w}"`);
  };
  section('docs/ARCHITECTURE.md', '## Own fields (track TUP2', [
    'tenant.personal_fields', 'tenant.personal_values', 'createPersonalValues', 'getMany', 'lost_since', 'isPersonalField', 'erasePersonalOnRecord', 'personalOnRecord',
    'personalData.export', 'exportUser', 'usePersonalValues', 'user_id', 'KUP6', 'KUP7',
  ]);
  section('docs/BUILD_REPORT.md', '## Final build, track TUP2', ['Not verified']);
  if (/exportUser.*nobody yet/.test(read('docs/ARCHITECTURE.md') + read('packages/server/src/personal/makers.ts'))) fail('a table still says that nobody uses exportUser');
  if (read('docs/THREAT_MODEL.md').includes('30 days after the member left: TUP2 decides')) fail('docs/THREAT_MODEL.md still leaves the values on records a restore deletes again to TUP2');
  if (!read('docs/DECISIONS.md').split('\n').some((l) => l.startsWith('- TUP2S'))) fail('docs/DECISIONS.md has no line "- TUP2S.."');
  const t12i = read('autobuild/specs/T12I/SPEC.md').split(/^(?=- \*\*Q12\.)/m);
  for (const [id, word] of [['Q12.109', 'erasePersonalOnRecord'], ['Q12.110', 'forgetPersonal'], ['Q12.111', 'on request']]) {
    if (existsSync(at('autobuild/specs/T12I/SPEC.md')) && !t12i.some((q) => q.startsWith(`- **${id}`) && q.includes(word) && q.includes('Q47.211'))) fail(`autobuild/specs/T12I/SPEC.md: ${id} lacks "${word}" with "Q47.211"`);
  }
  finish('documents of TUP2');
}

const commands = { lines, shared, reviewed, cases, remote, verify, whole, readings, owed, docs };
if (!commands[cmd]) {
  console.error(`usage: node autobuild/steps/tup2-checks.mjs <${Object.keys(commands).join('|')}>`);
  process.exit(2);
}
await commands[cmd]();
