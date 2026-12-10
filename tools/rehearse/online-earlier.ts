// The online steps of earlier releases in the upgrade rehearsal (tools/rehearse/upgrade.mjs,
// step 1), run with tsx before the load starts:
//
//   tsx tools/rehearse/online-earlier.ts [--target rehearsal]
//
// Runs to their end, with the runner of `pnpm db:online` (packages/db/src/online.ts), the steps
// of packages/db/online that come before the steps of this release (`earlierSteps` of
// tools/rehearse/online.mjs: 0002_search_index, 0100_launch_tenant_domain_hosts and
// 0101_launch_record_index_fill today), as the release before would have left them. `pnpm db:online`
// under load then skips them as done and runs the steps of this release only (0250, 0300, 0301,
// 0400 and 0401). Without this, 0101's 60-second wait ran under load and kept the load
// going about 40 seconds longer, and the job backlog of the longer load outlasted the 90 seconds
// the rehearsal waits for the queue (KPI K4, docs/DECISIONS.md). Exits 1 when a step fails.
import { fileURLToPath } from 'node:url';
import { targetFromArgs } from '../../packages/db/src/env.ts';
import { loadSteps, runOnline } from '../../packages/db/src/online.ts';
import { earlierSteps } from './online.mjs';

export async function runEarlierSteps(target: string | undefined): Promise<string[]> {
  const all = await loadSteps();
  const ids = new Set(earlierSteps(all.map((s) => s.id)));
  const steps = all.filter((s) => ids.has(s.id));
  const result = await runOnline({
    ...(target === undefined ? {} : { target }),
    steps,
    log: (line) => console.log(line),
  });
  return [...result.ran, ...result.skipped];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const done = await runEarlierSteps(targetFromArgs(process.argv.slice(2)));
    console.log(`online (earlier releases): done before the load: ${done.join(', ') || 'none'}`);
  } catch (error) {
    console.error(`online (earlier releases): ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  }
}
