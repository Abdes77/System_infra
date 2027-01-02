#!/usr/bin/env node
// Gives the reviewed code of a step of track TWS12 to GitHub before ab.mjs commits it (HANDOVER.md,
// "GitHub's run before the merge"). Whether a run counts is judged by gate.mjs alone.
//   offer <step> <board folder>   commits the tree as it stands, without touching tree or index, pushes that
//                                 commit to this track's branch, and takes it back in the next, local
//                                 commit: ab.mjs then finds the reviewer's changes uncommitted, as ever
//   free <board folder>           whether a pull request of the lane waits for a machine
//   see <commit>                  the run on a commit; one that waits for a machine for 20 minutes is
//                                 cancelled, and the run is made here
//   stop <run id>                 cancels a run of this branch
//   last <board folder>           the very end, after `ab.mjs finish` and the archive: one empty commit without
//                                 [skip ci] and its push, so that the head that lands gets its checks
//   ready                         whether that head has them, green, and the pull request goes to main. Nothing
//                                 is said to be ready to land before this passes
//   selftest                      all of it on made-up repositories
import { spawnSync } from 'node:child_process';
import { existsSync, chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);
const root = resolve(process.env.TWS12_GATE_ROOT || join(self, '../../../..'));
const REPO = 'repos/Abdes77/System_infra';
const BRANCH = 'claude/final-build-tws12';
/** The words with which GitHub starts no run (docs.github.com, "Skip workflow runs"). */
const SKIPS = /\[(skip ci|ci skip|no ci|skip actions|actions skip)\]|^skip-checks:/im;
const STATE = 'autobuild/state.json';
/** Order 1031: a run that waits longer is cancelled and made here. */
const WAIT_MINUTES = 20;
const OURS = (r) => r.head_branch === BRANCH && r.head_repository?.full_name === 'Abdes77/System_infra';
const GOES_ON = ['queued', 'waiting', 'pending', 'requested', 'in_progress'];
const [cmd, ...args] = process.argv.slice(2);

const fail = (message) => {
  console.error(`hub ${cmd ?? ''}: ${message}`);
  process.exit(1);
};
const run = (command, a, more = {}) => spawnSync(command, a, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, ...more });
const git = (a, more) => {
  const r = run('git', a, more);
  if (r.status !== 0) fail(`git ${a[0]} failed: ${(r.stderr || '').trim()}`);
  return r.stdout.trim();
};
const api = (path, ...more) => {
  const r = run('gh', ['api', `${REPO}/${path}`, ...more]);
  if (r.status !== 0) fail(`GitHub does not answer about ${path}: ${r.stderr.trim()}`);
  return r.stdout.trim() ? JSON.parse(r.stdout) : {};
};
const json = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);
const text = (rel) => (existsSync(join(root, rel)) ? readFileSync(join(root, rel), 'utf8') : '');

const ofBranch = (branch) => api(`actions/runs?event=pull_request&per_page=100&branch=${encodeURIComponent(branch)}`).workflow_runs;
const jobsOf = (id) => api(`actions/runs/${id}/jobs?per_page=100`).jobs;

/** Refuses while a pull request of the lane waits for a machine, by the board as it is now. */
function free(folder) {
  if (!folder || resolve(folder) === root) fail('name the folder of its own in which the board is read');
  const pull = spawnSync('git', ['-C', folder, 'pull', '-q'], { encoding: 'utf8' });
  if (pull.status !== 0) fail(`the board could not be read anew: ${pull.stderr.trim()}`);
  const lane = json(join(folder, 'state.json'))?.lane;
  if (!Array.isArray(lane)) fail(`${folder} holds no board`);
  for (const { pr, branch } of lane) {
    for (const r of ofBranch(branch).filter((x) => GOES_ON.includes(x.status))) {
      if (r.status !== 'in_progress' || jobsOf(r.id).some((j) => j.status === 'queued')) fail(`pull request ${pr} of the lane waits for a machine (run ${r.id}): no run is started now. Ask again later, or make the run here`);
    }
  }
  return `no pull request of the lane (${lane.length}) waits for a machine`;
}

function stop() {
  const [id] = args;
  const seen = api(`actions/runs/${id ?? fail('usage: stop <run id>')}`);
  if (!OURS(seen)) fail(`run ${id} is of ${seen.head_branch}, not of this track`);
  if (!GOES_ON.includes(seen.status)) return `run ${id} is ${seen.status} already`;
  api(`actions/runs/${id}/cancel`, '-X', 'POST');
  return `run ${id} is cancelled`;
}

/** The open pull request, which has to be the one draft and go where gate.mjs wants it now. Null when there is none. */
function pullRequest() {
  const r = run(process.execPath, [join(self, '../gate.mjs'), 'base']);
  if (r.status !== 0) fail(r.stderr.trim());
  const [ref, sha] = r.stdout.trim().split(' ');
  const prs = api(`pulls?state=open&head=Abdes77:${encodeURIComponent(BRANCH)}`);
  const [pr] = prs;
  if (prs.length > 1 || (pr && (!pr.draft || pr.base.ref !== ref || (sha && pr.base.sha !== sha)))) fail(`the open pull request has to be one draft to ${ref}${sha ? ` at ${sha}` : ''}, and there is: ${prs.map((p) => `${p.number} to ${p.base.ref} at ${p.base.sha}, ${p.draft ? 'draft' : 'NO draft'}`).join('; ')}`);
  return { pr, ref };
}

/**
 * Moves the branch here to `after` and pushes `offered`, one of its commits. First here, then there: whatever
 * breaks between the two, the next push needs no force.
 */
function give(head, offered, after) {
  if (SKIPS.test(git(['log', '-1', '--format=%B', offered]))) fail('the commit to be tested says [skip ci]: look at commit_trailer in plan.json');
  git(['update-ref', '-m', 'hub offer', `refs/heads/${BRANCH}`, after, head]);
  const pushed = run('git', ['push', '-q', 'origin', `${offered}:refs/heads/${BRANCH}`]);
  if (pushed.status === 0) return;
  // The line may have broken after GitHub had the commit. Only when GitHub says that it has not is it taken back.
  const there = run('git', ['ls-remote', 'origin', `refs/heads/${BRANCH}`]);
  if (there.status === 0 && there.stdout.split('\t')[0] === offered) return;
  if (there.status !== 0) fail(`the push failed (${pushed.stderr.trim()}), and GitHub does not say whether it has ${offered}. The branch here holds that commit, so nothing is lost and the next push needs no force. When GitHub answers: git ls-remote origin ${BRANCH}; if it is not there, offer again`);
  git(['update-ref', '-m', 'hub offer: not pushed', `refs/heads/${BRANCH}`, head, after]);
  fail(`nothing was changed here; the push failed: ${pushed.stderr.trim()}`);
}

function offer() {
  const [step, folder] = args;
  if (!step || !folder) fail('usage: offer <step> <board folder>');
  if (git(['rev-parse', '--abbrev-ref', 'HEAD']) !== BRANCH) fail(`this is not the branch ${BRANCH}`);
  if (run('git', ['rev-parse', '-q', '--verify', 'MERGE_HEAD']).status === 0) fail('a merge is in progress');
  const plan = json(join(root, 'autobuild/plan.json'));
  const planned = plan.steps.find((s) => s.id === step) ?? fail(`the plan has no step ${step}`);
  if (!planned.checks.some((c) => (c.cmd ?? c).includes(`gate.mjs evidence ${step} verify`))) fail(`no whole run is due at ${step}: one run for up to three steps, with the last of them`);
  const state = json(join(root, STATE));
  const now = state?.current ?? null;
  if (now?.id !== step && state?.steps?.[step]?.status !== 'done') fail(`${step} is neither in progress nor closed: its run comes when it is built and reviewed`);
  // In the review phase the tree holds code that an independent reviewer has ended with. Else nothing may be open.
  const head = git(['rev-parse', 'HEAD']);
  const index = join(root, '.git', `tws12-offer-${process.pid}`);
  const env = { ...process.env, GIT_INDEX_FILE: index };
  let tree;
  try {
    git(['read-tree', 'HEAD'], { env });
    git(['add', '-A', '--', ':(top)', `:(top,exclude)${STATE}`], { env });
    tree = git(['write-tree'], { env });
  } finally {
    rmSync(index, { force: true });
  }
  const open = tree !== git(['rev-parse', 'HEAD^{tree}']);
  if (now) {
    if (now.phase !== 'review' || !text(`autobuild/reports/${now.id}.review.md`).trim()) fail(`${now.id} is in progress and not reviewed: only reviewed code is tested for the gate`);
  } else if (open) fail('no step is in progress, and the tree has changes');
  for (const r of ofBranch(BRANCH).filter((x) => OURS(x) && GOES_ON.includes(x.status))) {
    const notes = run('git', ['grep', '--untracked', '-lE', `"run": "${r.id}"`, '--', 'autobuild/handoff/TWS12/runs/*.owed.json']).stdout.trim();
    if (notes) fail(`run ${r.id} goes on and a gate waits for it (${notes.split('\n')[0]}): a push would end it`);
  }
  free(folder);
  const { pr, ref } = pullRequest();
  const say = (subject, body) => `${subject}\n\n${body}\n\n${plan.commit_trailer.replace(/^\[skip ci\]\n+/m, '')}\n`;
  const offered = git(['commit-tree', tree, '-p', head, '-m', say(`${now?.id ?? step}: the reviewed code, for GitHub's run`, `Not the commit of the review: that follows, made by the gate. The whole run is due at ${step}.`)]);
  const after = open ? git(['commit-tree', `${head}^{tree}`, '-p', offered, '-m', say('Taken back here: the gate commits the review itself', '[skip ci]')]) : offered;
  give(head, offered, after);
  // GitHub has the commit. The older runs of this branch, which nobody waits for, end now.
  const older = ofBranch(BRANCH).filter((x) => OURS(x) && GOES_ON.includes(x.status) && x.head_sha !== offered);
  for (const r of older) api(`actions/runs/${r.id}/cancel`, '-X', 'POST');
  return [
    `offered: ${offered}${older.length ? `; cancelled: ${older.map((r) => r.id).join(', ')}` : ''}`,
    pr ? `pull request ${pr.number} (draft, to ${ref}) starts the run by itself` : `no pull request is open: gh api -X POST ${REPO}/pulls -F draft=true -f base=${ref} -f head=${BRANCH} -f title=... -f body=... (its opening starts the run; no [skip ci] in its title)`,
    `then: node autobuild/handoff/TWS12/hub.mjs see ${offered}`,
  ].join('\n');
}

function see() {
  const [commit] = args;
  if (!/^[0-9a-f]{40}$/.test(commit ?? '')) fail('usage: see <commit, 40 characters>');
  const found = api(`actions/runs?event=pull_request&head_sha=${commit}&per_page=100`).workflow_runs.filter((r) => r.path?.split('@')[0] === '.github/workflows/ci.yml');
  if (!found.length) fail(`GitHub has no run on ${commit}: is the draft pull request open, and does its newest commit say [skip ci]?`);
  const [r] = found.sort((a, b) => b.id - a.id);
  if (['queued', 'waiting', 'pending', 'requested'].includes(r.status)) {
    const minutes = Math.floor((Date.now() - Date.parse(r.created_at)) / 60_000);
    if (minutes < WAIT_MINUTES) return `run ${r.id} waits for a machine, ${minutes} minutes`;
    if (!OURS(r)) fail(`run ${r.id} is of ${r.head_branch}`);
    api(`actions/runs/${r.id}/cancel`, '-X', 'POST');
    return fail(`run ${r.id} waited ${minutes} minutes for a machine and is cancelled: make the run here (package-tests.sh)`);
  }
  const red = jobsOf(r.id).filter((j) => j.status === 'completed' && !['success', 'skipped'].includes(j.conclusion)).map((j) => j.name);
  if (red.length || (r.status === 'completed' && r.conclusion !== 'success')) fail(`run ${r.id} is ${r.status}, ${r.conclusion}, red: ${red.join(', ')}`);
  return `run ${r.id} is ${r.status === 'completed' ? 'green' : 'going on'}`;
}

/** The end: what stands here is committed and pushed, and the newest commit lets GitHub start its checks. */
function last() {
  const [folder] = args;
  if (!folder) fail('usage: last <board folder>');
  if (git(['rev-parse', '--abbrev-ref', 'HEAD']) !== BRANCH) fail(`this is not the branch ${BRANCH}`);
  if (git(['status', '--porcelain'])) fail('the tree is not clean: commit what belongs to the track first');
  // Once archived, the run stands there; at its old paths main has the files of another track.
  const at = existsSync(join(root, 'autobuild/archive/TWS12/plan.json')) ? 'autobuild/archive/TWS12' : 'autobuild';
  const state = json(join(root, at, 'state.json'));
  const plan = json(join(root, at, 'plan.json'));
  if (plan && (state?.status !== 'finished' || state.current)) fail('the run is not finished: ab.mjs finish, and the archive, come first');
  free(folder);
  const { pr, ref } = pullRequest();
  if (!pr || ref !== 'main') fail(`no draft pull request to main is open (gate.mjs base says ${ref})`);
  const head = git(['rev-parse', 'HEAD']);
  const trailer = git(['log', '-1', '--format=%(trailers:only=true)', head]);
  const made = git(['commit-tree', 'HEAD^{tree}', '-p', head, '-m', `TWS12: the head that lands\n\nNo change: the commits before it say that GitHub shall not start, this one does not.\n${trailer ? `\n${trailer}\n` : ''}`]);
  give(head, made, made);
  return `pushed: ${made}. Nothing is committed after it. When its run has ended: hub.mjs ready`;
}

function ready() {
  const head = git(['rev-parse', 'HEAD']);
  if (git(['ls-remote', 'origin', `refs/heads/${BRANCH}`]).split('\t')[0] !== head) fail(`GitHub's ${BRANCH} is not at ${head}`);
  const { pr, ref } = pullRequest();
  if (!pr || ref !== 'main') fail(`no draft pull request to main is open (gate.mjs base says ${ref})`);
  const merges = run(process.execPath, [join(self, '../gate.mjs'), 'merged', 'all']);
  if (merges.status !== 0) fail(`a merge of main is not sound: ${merges.stderr.trim()}`);
  if (pr.head?.sha !== head) fail(`pull request ${pr.number} stands at ${pr.head?.sha}, not at ${head}`);
  if (SKIPS.test(`${git(['log', '-1', '--format=%B', head])}\n${pr.title}`)) fail('the newest commit or the title of the pull request says [skip ci]: GitHub checks nothing. hub.mjs last');
  const [r] = api(`actions/runs?event=pull_request&head_sha=${head}&per_page=100`).workflow_runs.filter((x) => OURS(x) && x.path?.split('@')[0] === '.github/workflows/ci.yml').sort((a, b) => b.id - a.id);
  if (!r || r.status !== 'completed' || r.conclusion !== 'success') fail(r ? `run ${r.id} on the head is ${r.status}, ${r.conclusion}` : 'GitHub has no run on the head');
  const jobs = jobsOf(r.id);
  for (const name of ['verify', 'e2e']) if (!jobs.some((j) => j.name === name && j.conclusion === 'success')) fail(`run ${r.id} has no green job ${name}`);
  // The run has to be one for main: for another base ci.yml leaves the two checks with --reviewed out.
  const steps = jobs.find((j) => j.name === 'static')?.steps ?? [];
  for (const name of ['Frozen-contract changes are reviewed', 'Browser-test exceptions are reviewed']) if (!steps.some((s) => s.name === name && s.conclusion === 'success')) fail(`run ${r.id} left out "${name}": was the base not main when it began?`);
  return `the head ${head} is green in run ${r.id}, pull request ${pr.number} goes to main. To be landed with a merge commit, never squashed or rebased`;
}

// ---------- the test of this file ----------

function selftest() {
  const dir = mkdtempSync(join(tmpdir(), 'tws12-hub-'));
  let failed = 0;
  try {
    const here = join(dir, 'here');
    const board = join(dir, 'board');
    const at = (f) => join(here, f);
    const write = (f, t) => { mkdirSync(join(at(f), '..'), { recursive: true }); writeFileSync(at(f), typeof t === 'string' ? t : JSON.stringify(t)); };
    const sh = (cwd, ...a) => {
      const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...a], { cwd, encoding: 'utf8' });
      if (r.status !== 0) throw new Error(`${a.join(' ')}: ${r.stderr}`);
      return r.stdout.trim();
    };
    for (const d of ['remote', 'board.git', 'board', 'here']) mkdirSync(join(dir, d));
    sh(join(dir, 'remote'), 'init', '-q', '--bare');
    sh(join(dir, 'board.git'), 'init', '-q', '--bare', '-b', 'main');
    sh(dir, 'clone', '-q', join(dir, 'board.git'), board);
    writeFileSync(join(board, 'state.json'), JSON.stringify({ lane: [{ pr: 5, branch: 'lane-1' }] }));
    sh(board, 'checkout', '-q', '-B', 'main'); sh(board, 'add', '-A'); sh(board, 'commit', '-q', '-m', 'b'); sh(board, 'push', '-q', '-u', 'origin', 'main');
    sh(here, 'init', '-q', '-b', BRANCH);
    sh(here, 'config', 'user.name', 't'); sh(here, 'config', 'user.email', 't@example.test');
    sh(here, 'remote', 'add', 'origin', join(dir, 'remote'));
    const trailer = '[skip ci]\n\nCo-Authored-By: x <x@example.test>';
    const LANDED = '5a5a9a975084fc956b2e351d32a58b780a8891a5';
    const BASE = 'claude/final-build-bundle-18-a';
    const ours = { head_branch: BRANCH, head_repository: { full_name: 'Abdes77/System_infra' } };
    write('autobuild/plan.json', { commit_trailer: trailer, steps: [{ id: 'A', checks: [{ cmd: 'node gate.mjs evidence A' }] }, { id: 'B', checks: [{ cmd: 'node autobuild/handoff/TWS12/gate.mjs evidence B verify' }] }] });
    const state = (current, more = {}) => write(STATE, { current, ...more });
    state(null, { steps: { B: { status: 'done' } } });
    write('src/a.ts', '1\n'); write('src/gone.ts', 'x\n');
    sh(here, 'add', '-A'); sh(here, 'commit', '-q', '-m', 'built');
    sh(here, 'push', '-q', 'origin', BRANCH);
    const built = sh(here, 'rev-parse', 'HEAD');
    // `gh` answers from files, and notes what was cancelled.
    mkdirSync(join(dir, 'bin'));
    writeFileSync(join(dir, 'bin/gh'), `#!/bin/sh\ncase "$2" in */cancel) echo "$2" >> ${dir}/cancelled;; */jobs*) cat ${dir}/jobs;; *branch=lane*) cat ${dir}/lane;; *head_sha=*) cat ${dir}/of;; *actions/runs\\?*) if [ -e ${dir}/breaks ] && [ "$(git -C ${dir}/remote log -1 --format=%s ${BRANCH} | grep -c 'reviewed code')" = 1 ]; then echo broken >&2; exit 1; fi; cat ${dir}/mine;; */pulls*) cat ${dir}/pulls;; *) cat ${dir}/one;; esac\n`);
    chmodSync(join(dir, 'bin/gh'), 0o755);
    const gh = (f, v) => writeFileSync(join(dir, f), JSON.stringify(v));
    const reset = () => { gh('lane', { workflow_runs: [] }); gh('mine', { workflow_runs: [] }); gh('jobs', { jobs: [] }); gh('pulls', [{ number: 9, draft: true, base: { ref: BASE, sha: LANDED } }]); };
    reset();
    let tws1 = 'f'.repeat(40);
    const ask = (...a) => spawnSync(process.execPath, [self, ...a], { cwd: here, encoding: 'utf8', env: { ...process.env, TWS12_GATE_ROOT: here, TWS12_GATE_TWS1: tws1, PATH: `${join(dir, 'bin')}:${process.env.PATH}` } });
    const expect = (name, ok) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); if (!ok) failed += 1; };
    const refused = (name, word, ...a) => { const r = ask(...a); expect(name, r.status === 1 && r.stderr.includes(word)); };
    const cancelled = () => (existsSync(join(dir, 'cancelled')) ? readFileSync(join(dir, 'cancelled'), 'utf8') : '');

    write('src/a.ts', '2\n'); write('src/new.ts', 'n\n'); rmSync(at('src/gone.ts'));
    refused('changes without a step in progress', 'the tree has changes', 'offer', 'B', board);
    state({ id: 'B', phase: 'build' });
    refused('a step that is being built', 'not reviewed', 'offer', 'B', board);
    state({ id: 'B', phase: 'review' });
    refused('a review without its report', 'not reviewed', 'offer', 'B', board);
    write('autobuild/reports/B.review.md', 'fine\n');
    refused('a step at which no whole run is due', 'no whole run is due', 'offer', 'A', board);
    refused('the board read in this repository', 'folder of its own', 'offer', 'B', here);
    gh('lane', { workflow_runs: [{ id: 1, status: 'queued' }] });
    refused('while the lane waits for a machine', 'pull request 5 of the lane waits', 'offer', 'B', board);
    gh('lane', { workflow_runs: [{ id: 1, status: 'in_progress' }] }); gh('jobs', { jobs: [{ status: 'queued' }] });
    refused('while a part of its run does', 'waits for a machine', 'free', board);
    reset();
    write('autobuild/handoff/TWS12/runs/A.owed.json', '{\n "run": "77"\n}');
    gh('mine', { workflow_runs: [{ id: 77, status: 'in_progress', head_sha: 'x', ...ours }, { id: 78, status: 'in_progress', head_sha: 'x', ...ours, head_repository: { full_name: 'x/y' } }] });
    refused('while a run goes on that a gate waits for', 'a gate waits for it', 'offer', 'B', board);
    rmSync(at('autobuild/handoff/TWS12/runs/A.owed.json'));
    for (const [name, prs] of [['a pull request with another base', [{ number: 9, draft: true, base: { ref: 'main', sha: 'x' } }]], ['one whose base has moved', [{ number: 9, draft: true, base: { ref: BASE, sha: 'x' } }]], ['one that is no draft', [{ number: 9, draft: false, base: { ref: BASE, sha: LANDED } }]], ['two of them', [1, 2].map((number) => ({ number, draft: true, base: { ref: BASE, sha: LANDED } }))]]) {
      gh('pulls', prs);
      refused(name, 'has to be one draft to', 'offer', 'B', board);
    }
    reset();
    gh('mine', { workflow_runs: [{ id: 77, status: 'in_progress', head_sha: 'x', ...ours }, { id: 78, status: 'in_progress', head_sha: 'x', ...ours, head_repository: { full_name: 'x/y' } }] });
    state({ id: 'A', phase: 'review' }); write('autobuild/reports/A.review.md', 'fine\n');
    refused('a run for a stack whose last step is not built', 'neither in progress nor closed', 'offer', 'B', board);
    rmSync(at('autobuild/reports/A.review.md')); state({ id: 'B', phase: 'review' });
    sh(here, 'remote', 'set-url', '--push', 'origin', join(dir, 'nowhere'));
    refused('a push that fails', 'nothing was changed here', 'offer', 'B', board);
    sh(here, 'remote', 'set-url', '--push', 'origin', join(dir, 'remote'));
    expect('all that changed nothing', sh(here, 'rev-parse', 'HEAD') === built && cancelled() === '');
    const before = sh(here, 'status', '--porcelain');
    const r = ask('offer', 'B', board);
    const offered = /^offered: ([0-9a-f]{40}); cancelled: 77$/m.exec(r.stdout)?.[1];
    expect('the tree is offered, and the older run cancelled', r.status === 0 && Boolean(offered) && cancelled().includes('runs/77/cancel') && !cancelled().includes('runs/78/'));
    if (r.status) console.log(r.stderr);
    expect('GitHub has that commit, and nothing later', sh(join(dir, 'remote'), 'rev-parse', BRANCH) === offered);
    expect('it holds the whole tree but state.json', sh(here, 'show', `${offered}:src/a.ts`) === '2' && sh(here, 'show', `${offered}:src/new.ts`) === 'n' && !sh(here, 'ls-tree', '-r', '--name-only', offered).includes('gone.ts') && sh(here, 'show', `${offered}:${STATE}`) === sh(here, 'show', `${built}:${STATE}`));
    expect('its words start a run, those of the one after it do not', !sh(here, 'log', '-1', '--format=%B', offered).includes('[skip ci]') && sh(here, 'log', '-1', '--format=%B').includes('[skip ci]') && sh(here, 'log', '-1', '--format=%B', offered).includes('Co-Authored-By'));
    expect('tree and index are as they were', sh(here, 'status', '--porcelain') === before && readFileSync(at('src/a.ts'), 'utf8') === '2\n');
    expect('and here the branch stands on the built code again', sh(here, 'rev-parse', 'HEAD^{tree}') === sh(here, 'rev-parse', `${built}^{tree}`) && sh(here, 'rev-parse', 'HEAD^') === offered);
    sh(here, 'add', '-A'); sh(here, 'commit', '-q', '-m', 'B: review\n\n[skip ci]');
    sh(here, 'push', '-q', 'origin', BRANCH);
    expect('the later push needs no force', sh(join(dir, 'remote'), 'rev-parse', BRANCH) === sh(here, 'rev-parse', 'HEAD'));
    state(null, { steps: { B: { status: 'done' } } }); sh(here, 'commit', '-qam', 'state');
    // GitHub breaks off after the push: the branch here has to hold what was pushed.
    reset();
    writeFileSync(join(dir, 'mine'), 'no json');
    write('src/a.ts', '3\n'); state({ id: 'B', phase: 'review' });
    gh('mine', { workflow_runs: [] });
    writeFileSync(join(dir, 'breaks'), '');
    const broken = ask('offer', 'B', board);
    rmSync(join(dir, 'breaks'));
    expect('when GitHub breaks off after the push, the next push still needs no force', broken.status === 1 && run('git', ['merge-base', '--is-ancestor', sh(join(dir, 'remote'), 'rev-parse', BRANCH), 'HEAD'], { cwd: here }).status === 0 && readFileSync(at('src/a.ts'), 'utf8') === '3\n' && sh(here, 'rev-parse', 'HEAD') !== sh(join(dir, 'remote'), 'rev-parse', BRANCH));
    // The line breaks after GitHub has the commit: `git push` says that it failed.
    const real = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
    mkdirSync(join(dir, 'broken'));
    writeFileSync(join(dir, 'broken/git'), `#!/bin/sh\nif [ "$1" = push ]; then ${real} "$@"; exit 128; fi\n[ "$1" = ls-remote ] && [ -e ${dir}/silent ] && exit 128\nexec ${real} "$@"\n`);
    chmodSync(join(dir, 'broken/git'), 0o755);
    const cut = () => spawnSync(process.execPath, [self, 'offer', 'B', board], { cwd: here, encoding: 'utf8', env: { ...process.env, TWS12_GATE_ROOT: here, PATH: `${join(dir, 'broken')}:${join(dir, 'bin')}:${process.env.PATH}` } });
    const holds = () => run('git', ['merge-base', '--is-ancestor', sh(join(dir, 'remote'), 'rev-parse', BRANCH), 'HEAD'], { cwd: here }).status === 0;
    const one = cut();
    expect('a push that came through though it says it failed counts', one.status === 0 && one.stdout.startsWith('offered: ') && holds());
    writeFileSync(join(dir, 'silent'), '');
    const two = cut();
    expect('when GitHub does not say, the branch here keeps the commit', two.status === 1 && two.stderr.includes('the next push needs no force') && holds());
    state(null, { steps: { B: { status: 'done' } } });
    sh(here, 'add', '-A'); sh(here, 'commit', '-q', '-m', 'B: again\n\n[skip ci]'); sh(here, 'push', '-q', 'origin', BRANCH);
    reset();
    gh('pulls', []);
    const closing = ask('offer', 'B', board);
    expect('at the closing, on a clean tree, one empty commit, and how the pull request is opened', closing.status === 0 && closing.stdout.includes(`-F draft=true -f base=${BASE}`) && sh(here, 'rev-parse', 'HEAD') === sh(join(dir, 'remote'), 'rev-parse', BRANCH) && sh(here, 'rev-parse', 'HEAD^{tree}') === sh(here, 'rev-parse', 'HEAD~1^{tree}'));

    const at20 = (m) => new Date(Date.now() - m * 60_000).toISOString();
    const c = 'a'.repeat(40);
    const of = (more) => gh('of', { workflow_runs: [{ id: 8, path: '.github/workflows/ci.yml', ...ours, created_at: at20(5), ...more }] });
    gh('of', { workflow_runs: [] });
    refused('no run', 'no run on', 'see', c);
    of({ status: 'queued' });
    expect('five minutes of waiting are borne', ask('see', c).stdout.includes('waits for a machine, 5 minutes'));
    of({ status: 'queued', created_at: at20(21) });
    refused('after 20 it is cancelled and made here', 'make the run here', 'see', c);
    expect('really', cancelled().includes('runs/8/cancel'));
    of({ status: 'in_progress', conclusion: null });
    expect('one that goes on', ask('see', c).stdout.includes('run 8 is going on'));
    gh('jobs', { jobs: [{ name: 'static', status: 'completed', conclusion: 'failure' }] });
    refused('red before its end', 'red: static', 'see', c);
    gh('one', { ...ours, head_branch: 'another', status: 'queued' });
    refused("another track's run is never cancelled", 'not of this track', 'stop', '4');
    gh('one', { ...ours, status: 'queued' });
    of({ status: 'queued', created_at: at20(21), head_repository: { full_name: 'x/y' } });
    refused('nor by `see`', 'is of', 'see', c);
    expect('ours is', ask('stop', '4').status === 0 && cancelled().includes('runs/4/cancel'));

    // The end. Main with TWS1 is merged, the run is finished.
    reset();
    refused('the last commit not before the run is finished', 'not finished', 'last', board);
    state(null, { status: 'finished', steps: {} }); sh(here, 'commit', '-qam', 'finished\n\n[skip ci]');
    refused('nor while the pull request goes elsewhere', 'no draft pull request to main', 'last', board);
    sh(here, 'checkout', '-q', '-b', 'm');
    for (const f of ['packages/server/src/sites/store.ts', ...['kws4', 'kws6', 'cache'].map((n) => `tools/kpi/sites/${n}.mjs`)]) write(f, 'export {};\n');
    sh(here, 'add', '-A'); sh(here, 'commit', '-q', '-m', 'main'); tws1 = sh(here, 'rev-parse', 'HEAD'); sh(here, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    sh(here, 'checkout', '-q', BRANCH);
    const planNow = json(at('autobuild/plan.json'));
    write('autobuild/plan.json', { ...planNow, project: 'erp-final-TWS12' }); sh(here, 'commit', '-qam', 'plan');
    sh(here, 'merge', '-q', '--no-ff', '-m', 'merge\n\n[skip ci]', 'm');
    refused('nor with the old base', 'has to be one draft to main', 'last', board);
    const final = (sha, title = 'TWS12') => gh('pulls', [{ number: 9, draft: true, title, base: { ref: 'main', sha: 'x' }, head: { sha } }]);
    sh(here, 'push', '-q', 'origin', BRANCH);
    final(sh(here, 'rev-parse', 'HEAD'));
    refused('a head that says [skip ci] is not ready', 'says [skip ci]', 'ready');
    mkdirSync(at('autobuild/archive/TWS12'), { recursive: true }); sh(here, 'mv', 'autobuild/plan.json', STATE, 'autobuild/archive/TWS12/'); sh(here, 'commit', '-q', '-m', 'archived\n\n[skip ci]\n\nCo-Authored-By: x <x@example.test>');
    const pushed = ask('last', board);
    const tip = sh(here, 'rev-parse', 'HEAD');
    expect('the last commit is empty, pushed, and lets GitHub start', pushed.status === 0 && sh(join(dir, 'remote'), 'rev-parse', BRANCH) === tip && sh(here, 'rev-parse', 'HEAD^{tree}') === sh(here, 'rev-parse', 'HEAD~1^{tree}') && !sh(here, 'log', '-1', '--format=%B').includes('[skip ci]') && sh(here, 'log', '-1', '--format=%B').endsWith('Co-Authored-By: x <x@example.test>'));
    final(tip);
    gh('of', { workflow_runs: [] });
    refused('without a run it is not ready', 'no run on the head', 'ready');
    of({ status: 'completed', conclusion: 'success' });
    const steps = ['Frozen-contract changes are reviewed', 'Browser-test exceptions are reviewed'].map((name) => ({ name, conclusion: 'success' }));
    gh('jobs', { jobs: [{ name: 'static', conclusion: 'success', steps: [steps[0], { ...steps[1], conclusion: 'skipped' }] }, { name: 'verify', conclusion: 'success' }, { name: 'e2e', conclusion: 'success' }] });
    refused('nor with a run that began for another base', 'left out "Browser-test', 'ready');
    gh('jobs', { jobs: [{ name: 'static', conclusion: 'success', steps }, { name: 'verify', conclusion: 'success' }, { name: 'e2e', conclusion: 'success' }] });
    expect('with its green run it is', ask('ready').stdout.includes('goes to main. To be landed with a merge commit'));
    final(tip, 'TWS12 [skip ci]');
    refused('nor with a title that would keep main from its release', 'title of the pull request', 'ready');
    final('b'.repeat(40));
    refused('nor when the pull request stands elsewhere', 'not at', 'ready');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  if (failed) fail(`${failed} cases failed`);
  return 'every case as it should be';
}

const commands = { offer, free: () => free(args[0]), see, stop, last, ready, selftest };
if (!Object.hasOwn(commands, cmd ?? '')) fail(`usage: hub.mjs ${Object.keys(commands).join(' | ')}`);
console.log(commands[cmd]());
