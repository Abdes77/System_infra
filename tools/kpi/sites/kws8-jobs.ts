// A process of the jobs in KWS8 (./kws8.mjs): the queue's own runner with the jobs of the entries
// and of the websites, told by the worker which workspace to work for. Two of them work side by side,
// for one queue gives the jobs of a workspace one at a time.
//
// Its seams are those of the job `sites.entry` (packages/server/src/sites/entries/job.ts): a, b and c
// after its parts and d before the commit of the last; `done`, that commit told and not answered, is
// in the database (./kws8-database.ts). The notices to people are not run: KWS8 does not count them.
import { setDbLimits } from '../../../packages/db/src/index.ts';
import { runJobsUntilIdle } from '../../../packages/jobs/src/testing.ts';
import { registerSiteEntryCleanJobs } from '../../../packages/server/src/sites/entries/clean-job.ts';
import {
  entryHooks,
  registerSiteEntryJobs,
} from '../../../packages/server/src/sites/entries/job.ts';
import { registerSitesJobs } from '../../../packages/server/src/sites/jobs.ts';
import { at, listen, say, type ToChild } from './kws8-seams.ts';
import { useVisitors } from './kws8-visitors.ts';

// Enough for one queue, whose jobs of a workspace run one at a time; the database gives a hundred
// connections to all lanes together.
setDbLimits({ tenantConnections: 2, platformConnections: 1 });
useVisitors();
registerSitesJobs();
registerSiteEntryJobs();
registerSiteEntryCleanJobs();
entryHooks.at = (seam, entryId) => at(seam, entryId);

async function run({ run: tenantId, passes }: Extract<ToChild, { run: string }>): Promise<void> {
  try {
    const ran = await runJobsUntilIdle({ tenantIds: [tenantId], maxPasses: passes });
    say({ ran: ran.map(({ job, outcome }) => ({ job, outcome })) });
  } catch (error) {
    say({ broke: error instanceof Error ? (error.stack ?? error.message) : String(error) });
  }
}

listen((message) => {
  if ('run' in message) void run(message);
});
say({ ready: true });
