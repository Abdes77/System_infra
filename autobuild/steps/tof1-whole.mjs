#!/usr/bin/env node
// The whole run of the acceptance of track TOF1 is GitHub's run on the head of the track's draft pull request
// (board orders 995 and 1031; docs/DECISIONS.md, "TUI16", is the pattern). This asks GitHub for it, not a report:
//
//   node autobuild/steps/tof1-whole.mjs
//
// The last line `TOF1S10: GitHub run <number>, every job green at <commit, 40 characters>` of
// autobuild/reports/TOF1B-whole-runs.md names the run. It counts when it ended with every job green, those of
// `verify` and `e2e` among them (`migrate` and `deploy` are skipped for a pull request), and when this tree
// holds the same content as that commit everywhere but in `autobuild/`. Anything else exits with 1.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const FILE = 'autobuild/reports/TOF1B-whole-runs.md';
const REPO = 'repos/Abdes77/System_infra';
const LINE = /^TOF1S10: GitHub run (\d+), every job green at ([0-9a-f]{40})$/gm;

const stop = (message) => {
  console.error(`tof1-whole: ${message}`);
  process.exit(1);
};
const run = (command, args) => spawnSync(command, args, { encoding: 'utf8', maxBuffer: 1 << 28 });
const api = (path) => {
  const r = run('gh', ['api', `${REPO}/${path}`]);
  if (r.status !== 0) stop(`GitHub does not answer: ${(r.stderr ?? '').trim()}`);
  return JSON.parse(r.stdout);
};

const line = [...(existsSync(FILE) ? readFileSync(FILE, 'utf8') : '').matchAll(LINE)].at(-1);
if (!line) stop(`${FILE} lacks the line of the green GitHub run on the final head`);
const [, number, sha] = line;

const found = api(`actions/runs?head_sha=${sha}&per_page=100`).workflow_runs.find(
  (r) => r.name === 'ci' && String(r.run_number) === number,
);
if (!found) stop(`GitHub has no run ${number} of ci on ${sha}`);
if (found.status !== 'completed' || found.conclusion !== 'success')
  stop(`run ${number} is ${found.status}, ${found.conclusion}`);
const { jobs, total_count: total } = api(`actions/runs/${found.id}/jobs?per_page=100`);
if (jobs.length !== total) stop(`run ${number} has ${total} jobs, ${jobs.length} were read`);
for (const name of ['verify', 'e2e'])
  if (!jobs.some((j) => j.name === name && j.conclusion === 'success'))
    stop(`run ${number}: the job ${name} is not green`);
const spared = new Set(['migrate', 'deploy']);
const red = jobs.filter(
  (j) => j.conclusion !== 'success' && !(j.conclusion === 'skipped' && spared.has(j.name)),
);
if (red.length > 0) stop(`run ${number}: not green: ${red.map((j) => j.name).join(', ')}`);

const paths = ['--', '.', ':(exclude)autobuild'];
const differs = run('git', ['diff', '--name-only', sha, ...paths]);
const fresh = run('git', ['ls-files', '--others', '--exclude-standard', ...paths]);
if (differs.status !== 0 || fresh.status !== 0) stop(`git cannot compare the tree with ${sha}`);
const other = (differs.stdout + fresh.stdout).trim();
if (other) stop(`the tree differs from ${sha}:\n${other}`);
console.log(`tof1-whole ok: GitHub run ${number} is green on ${sha}, and this tree is the same`);
