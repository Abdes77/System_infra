// node autobuild/steps/ts6b-fullrun-cases.mjs
// The planted cases of the check `fullrun` (ts6b-checks.mjs of this tree): when GitHub's run takes the
// place of the local full verify (order 1031 of the coordination state) and when not. It asks GitHub
// for the run 52706154893 (head 80b4efde52, green) and works in a scratch clone at a9432f8343, whose
// code is that head's; the changed answers come from a stand-in for `gh` that lies in one point each.
// Nothing of this tree is written. Exits 1 when a case ends otherwise than expected.
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const RUN = '52706154893';
const AT = 'a9432f8343';
const scratch = mkdtempSync(join(tmpdir(), 'ts6b-fullrun-'));
process.on('exit', () => rmSync(scratch, { recursive: true, force: true }));
const R = join(scratch, 'clone/');
const bin = join(scratch, 'bin');
const none = join(scratch, 'none');

function must(command, args, options = {}) {
  const done = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...options });
  if (done.status !== 0) {
    console.error(`${command} ${args.join(' ')}: ${done.stderr}`);
    process.exit(1);
  }
  return done.stdout;
}
const git = (...args) => must('git', ['-c', 'user.name=cases', '-c', 'user.email=cases@example.test', ...args], { cwd: R });

must('git', ['clone', '-q', '--shared', repo, R]);
const real = {
  run: JSON.parse(must('gh', ['api', `repos/Abdes77/System_infra/actions/runs/${RUN}`])),
  jobs: JSON.parse(must('gh', ['api', `repos/Abdes77/System_infra/actions/runs/${RUN}/jobs?filter=latest&per_page=100`])),
};
const LOGS = `repos/Abdes77/System_infra/actions/jobs/${real.jobs.jobs.find((j) => j.name === 'static').id}/logs`;
real.log = must('gh', ['api', LOGS]);
// The stand-in answers from three files, the log of the job `static` only under its own address; two more say how it ends.
mkdirSync(bin);
mkdirSync(none);
for (const tool of ['git', 'node']) symlinkSync(must('which', [tool]).trim(), join(none, tool));
writeFileSync(join(bin, 'gh'), `#!/bin/sh\ncase "$2" in '${LOGS}') cat '${scratch}/log'; exit $(cat '${scratch}/logexit');; */logs) exit 1;; *jobs*) cat '${scratch}/jobs.json';; *) cat '${scratch}/run.json';; esac\nexit $(cat '${scratch}/exit')\n`, { mode: 0o755 });

let count = 0;
let wrong = 0;
const LINE = `Verify: exit 0 by GitHub's run ${RUN} (head 80b4efde52, 30 December 2026)`;

/** One case: `want` null is a pass, a text is what the refusal says. `lie` changes GitHub's answer, `tree` the clone. */
function check(name, want, { report = LINE, lie, tree, at = AT, ends = 0, logEnds = 0, path } = {}) {
  git('checkout', '-q', '-f', '--detach', at);
  git('clean', '-qfdx');
  copyFileSync(join(repo, 'autobuild/steps/ts6b-checks.mjs'), join(R, 'autobuild/steps/ts6b-checks.mjs'));
  writeFileSync(join(R, 'autobuild/reports/TS6BS15a.md'), `# TS6BS15\n\n${report}\n`);
  tree?.();
  let env = process.env;
  if (lie || ends || logEnds) {
    const answer = structuredClone(real);
    lie?.(answer);
    writeFileSync(join(scratch, 'run.json'), JSON.stringify(answer.run));
    writeFileSync(join(scratch, 'jobs.json'), JSON.stringify(answer.jobs));
    writeFileSync(join(scratch, 'log'), answer.log);
    writeFileSync(join(scratch, 'exit'), String(ends));
    writeFileSync(join(scratch, 'logexit'), String(logEnds));
    env = { ...env, PATH: `${bin}:${env.PATH}` };
  }
  if (path) env = { ...env, PATH: path };
  const done = spawnSync(process.execPath, ['autobuild/steps/ts6b-checks.mjs', 'fullrun', 'TS6BS15a'], { cwd: R, encoding: 'utf8', env });
  const ok = want === null ? done.status === 0 : done.status === 1 && done.stderr.includes(want);
  count += 1;
  if (!ok) wrong += 1;
  console.log(`${ok ? 'as expected' : 'WRONG'} | ${name} | exit ${done.status}\n     ${(done.stderr || done.stdout).trim().slice(0, 260)}`);
}
const job = (answer, name) => answer.jobs.jobs.find((j) => j.name === name);

check('the true run on its own code', null);
check('the stand-in with the true answers', null, { lie: () => {} });
check('a document changed since', null, { tree: () => writeFileSync(join(R, 'docs/KPI_LOG.md'), 'x') });
check('no such run at GitHub', 'could not be asked', { report: LINE.replace(RUN, '1') });
check('GitHub does not answer', 'could not be asked', { ends: 1 });
check('no gh on the machine', 'could not be asked', { path: none });
check('GitHub answers something else', 'could not be asked', { lie: (a) => { a.jobs = 'x'; } });
check('the line without an id', 'in another form', { report: "Verify: exit 0 by GitHub's run" });
check('the id with letters behind it', 'in another form', { report: LINE.replace(RUN, `${RUN}x`) });
check('two lines', 'in another form', { report: `${LINE}\n${LINE}` });
check('another run answers', 'answered with the run', { lie: (a) => { a.run.id = 7; } });
check('still running', '"in_progress"', { lie: (a) => { a.run.status = 'in_progress'; a.run.conclusion = null; } });
check('failed', 'the result "failure"', { lie: (a) => { a.run.conclusion = 'failure'; } });
check('cancelled', 'the result "cancelled"', { lie: (a) => { a.run.conclusion = 'cancelled'; } });
check('a red job in a green run', '"tests (3)" ended with "failure"', { lie: (a) => { job(a, 'tests (3)').conclusion = 'failure'; } });
check('a skipped job', '"second-factor" ended with "skipped"', { lie: (a) => { job(a, 'second-factor').conclusion = 'skipped'; } });
check('a shard is missing', 'no job "browser (2)"', { lie: (a) => { a.jobs.jobs = a.jobs.jobs.filter((j) => j.name !== 'browser (2)'); a.jobs.total_count -= 1; } });
check('a job is missing', 'no job "static"', { lie: (a) => { a.jobs.jobs = a.jobs.jobs.filter((j) => j.name !== 'static'); a.jobs.total_count -= 1; } });
check('more jobs than listed', 'jobs were listed', { lie: (a) => { a.jobs.total_count += 1; } });
check('another workflow', 'a run of .github/workflows/finder-catalogue.yml', { lie: (a) => { a.run.path = '.github/workflows/finder-catalogue.yml'; } });
check('not the pull request', 'started by "push"', { lie: (a) => { a.run.event = 'push'; } });
check('another branch', 'not on claude/final-build-ts6b-f-a', { lie: (a) => { a.run.head_branch = 'main'; } });
check('a fork', 'it ran on someone/System_infra', { lie: (a) => { a.run.head_repository.full_name = 'someone/System_infra'; } });
check('a head that is not in the branch', 'is no commit of this branch', { lie: (a) => { a.run.head_sha = '5656e4d24aca2e9c3df57677521455c9310e188b'; } });
check('a head nobody knows', 'is no commit of this branch', { lie: (a) => { a.run.head_sha = 'f'.repeat(40); } });
check('main merged since', 'takes a new run', { at: 'a5a38465ad' });
check('suites.json changed, not committed', 'takes a new run: tools/accept/suites.json', { tree: () => writeFileSync(join(R, 'tools/accept/suites.json'), '{}') });
for (const file of ['packages/db/src/create.ts', 'apps/client/package.json', 'e2e/signup.spec.ts', '.github/workflows/ci.yml', 'package.json']) {
  check(`${file} changed and committed`, `takes a new run: ${file}`, { tree: () => { writeFileSync(join(R, file), 'x'); git('commit', '-qam', 'x'); } });
}
check('changed, committed and changed back in the tree only', 'takes a new run: package.json', { tree: () => { writeFileSync(join(R, 'package.json'), 'x'); git('commit', '-qam', 'x'); git('checkout', '-q', 'HEAD^', '--', 'package.json'); } });
check('a new file, not added', 'takes a new run: packages/db/src/x.ts', { tree: () => writeFileSync(join(R, 'packages/db/src/x.ts'), 'x') });
check('a file moved into docs/', 'takes a new run: packages/db/src/seal.ts', { tree: () => { renameSync(join(R, 'packages/db/src/seal.ts'), join(R, 'docs/seal.ts')); git('add', '-A'); git('commit', '-qm', 'x'); } });

// The main the run was joined with (the log of its job `static`): in the head, or without code since.
const HEAD = real.run.head_sha;
const MAIN = 'b7b7de539b9230d006aee5d5e409dd51e8951c4b';
const joinedWith = (main) => (a) => { a.log = a.log.replaceAll(MAIN, main); };
/** A commit on that main which changes these files, and nothing of the clone's tree. */
function mainWith(...files) {
  git('checkout', '-q', '-f', '--detach', MAIN);
  for (const file of files) writeFileSync(join(R, file), 'x');
  git('add', '-A');
  git('commit', '-qm', 'main moved');
  return git('rev-parse', 'HEAD').trim();
}
check('joined with a later main that changed code', 'is not in the head and changed', { lie: joinedWith('5656e4d24aca2e9c3df57677521455c9310e188b') });
check('joined with a later main that changed one file of code', 'changed 1 file(s) of code (package.json)', { lie: joinedWith(mainWith('package.json', 'docs/KPI_LOG.md')) });
check('joined with a later main that changed a contract', 'changed 1 file(s) of code (docs/contracts/tenancy.md)', { lie: joinedWith(mainWith('docs/contracts/tenancy.md')) });
check('joined with a later main that changed documents only', null, { lie: joinedWith(mainWith('docs/KPI_LOG.md', 'autobuild/FINDINGS.md')) });
check('joined with an older main, which the head holds', null, { lie: joinedWith(git('rev-parse', 'e7da8fba17').trim()) });
check('joined with a main nobody knows', 'is not known here', { lie: joinedWith('f'.repeat(40)) });
check('the log cannot be read', 'could not be read', { logEnds: 1 });
check('the log names no merge', 'names 0 merges', { lie: (a) => { a.log = a.log.replaceAll('HEAD is now at', 'HEAD was at'); } });
check('the log names two merges', 'names 2 merges', { lie: (a) => { a.log += `\n2026-12-30T08:00:00.0000000Z HEAD is now at 1234567890 Merge ${HEAD} into ${'a'.repeat(40)}\n`; } });
check('the log names another head', 'tested the head', { lie: (a) => { a.log = a.log.replaceAll(`Merge ${HEAD}`, `Merge ${'a'.repeat(40)}`); } });
check('a contract changed and committed', 'takes a new run: docs/contracts/tenancy.md', { tree: () => { writeFileSync(join(R, 'docs/contracts/tenancy.md'), 'x'); git('commit', '-qam', 'x'); } });
check('a contract changed, not committed', 'takes a new run: docs/contracts/tenancy.md', { tree: () => writeFileSync(join(R, 'docs/contracts/tenancy.md'), 'x') });

// The local record, as before.
const local = (record) => () => {
  mkdirSync(join(R, '.tmp/verify'), { recursive: true });
  writeFileSync(join(R, '.tmp/verify/vitest.json'), JSON.stringify(record));
};
const passed = (n) => Array.from({ length: n }, (_, i) => ({ name: `f${i}`, status: 'passed' }));
const LOCAL = 'Verify: exit 0 in 3000 s';
const later = Date.UTC(2030, 0, 1);
check('local: a full record', null, { report: LOCAL, tree: local({ startTime: later, testResults: passed(1300) }) });
check('local: no record', 'vitest.json is missing', { report: LOCAL });
check('local: older than the last commit', 'older than the last commit', { report: LOCAL, tree: local({ startTime: 0, testResults: passed(1300) }) });
check('local: a part only', 'only 12 test files ran', { report: LOCAL, tree: local({ startTime: later, testResults: passed(12) }) });
check('local: a failed file', 'failed in the full run', { report: LOCAL, tree: local({ startTime: later, testResults: [...passed(1300), { name: 'g', status: 'failed' }] }) });
check('local: no line in the report', 'has no line that starts', { report: 'nothing', tree: local({ startTime: later, testResults: passed(1300) }) });
check("a false line on GitHub's run is not saved by a good local record", 'the result "failure"', { report: `${LOCAL}\n${LINE}`, lie: (a) => { a.run.conclusion = 'failure'; }, tree: local({ startTime: later, testResults: passed(1300) }) });

console.log(`${count - wrong} of ${count} as expected`);
process.exitCode = wrong === 0 ? 0 : 1;
