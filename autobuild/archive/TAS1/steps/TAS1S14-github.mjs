// The full verify of TAS1S14 (order 1031, point 1): passes only when GitHub's run on a pushed commit of this
// branch is green in `verify` and `e2e`, and nothing outside autobuild/ and docs/ differs between that commit
// and the working tree, files git does not know included. Waits for a run that is still going.
import { execFileSync, spawnSync } from 'node:child_process';

const REPO = 'repos/abdes77/system_infra';
const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 26 }).trim();
const CODE = ['.', ':!autobuild', ':!docs'];
const unknown = run('git', ['ls-files', '--others', '--exclude-standard', '--', ...CODE]);
if (unknown) fail(`files that no run has seen: ${unknown}`);
const same = run('git', ['rev-list', '--first-parent', '-n', '30', 'HEAD'])
  .split('\n')
  .filter((sha) => spawnSync('git', ['diff', '--quiet', sha, '--', ...CODE]).status === 0);

function fail(why) {
  console.error(`GitHub's run does not stand for the full verify: ${why}`);
  process.exit(1);
}

for (;;) {
  let going = false;
  for (const sha of same) {
    let runs;
    try {
      runs = JSON.parse(run('gh', ['api', `${REPO}/actions/runs?head_sha=${sha}&event=pull_request`]));
    } catch {
      going = true; // GitHub did not answer: asked again.
      continue;
    }
    for (const each of runs.workflow_runs.filter(({ name }) => name === 'ci')) {
      if (each.status !== 'completed') going = true;
      if (each.conclusion !== 'success') continue;
      const { jobs } = JSON.parse(run('gh', ['api', `${REPO}/actions/runs/${each.id}/jobs?per_page=100`]));
      const isGreen = (name) => jobs.some((job) => job.name === name && job.conclusion === 'success');
      if (!isGreen('verify') || !isGreen('e2e')) continue;
      const seconds = Math.round((Date.parse(each.updated_at) - Date.parse(each.run_started_at)) / 1000);
      console.log(`verify: run ${each.id} on head ${sha} is green in ${seconds} s; no code differs since`);
      process.exit(0);
    }
  }
  if (!going) fail(`no green and no running run on a commit with this code (${same.length} such commits)`);
  await new Promise((resolve) => setTimeout(resolve, 60_000));
}
