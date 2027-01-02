// A second process that runs the jobs of a workspace (race.test.ts, kill.test.ts): with connections and
// a queue of its own, for one queue gives a workspace's jobs of `automation` one at a time. Started
// with an IPC channel by `EntryRunner` of ./entry-runner.ts; one message, one `runJobsUntilIdle`.
// With `ENTRIES_ALONE` it knows the jobs of the entries and no other.
// `killAt`: it kills itself with SIGKILL when a run comes to that seam of either job.
import { resetLoaderCaches } from '@erp/config/server';
import { runJobsUntilIdle } from '@erp/jobs/testing';
import { registerServerJobs } from '../../../src/index.ts';
import { entryHooks, registerSiteEntryJobs } from '../../../src/sites/entries/job.ts';
import { tellHooks } from '../../../src/sites/entries/tell.ts';
import { ENTRIES_ALONE, type RunOrder, type RunReport } from './entry-runner.ts';
import { SHARED_PASSES } from './lead-support.ts';

if (process.argv.includes(ENTRIES_ALONE)) registerSiteEntryJobs();
else registerServerJobs();
const say = (report: RunReport): void => {
  process.send?.(report);
};

process.on('message', async ({ tenantId, killAt }: RunOrder) => {
  // The workspace may have published something since the last run of this process.
  resetLoaderCaches();
  const die = async (seam: string) => {
    if (seam !== killAt) return;
    process.kill(process.pid, 'SIGKILL');
    await new Promise(() => {}); // not one statement more
  };
  entryHooks.at = die;
  tellHooks.at = die;
  try {
    const ran = await runJobsUntilIdle({ tenantIds: [tenantId], maxPasses: SHARED_PASSES });
    say({ runs: ran.map(({ job, ref, outcome }) => ({ job, ref, outcome })) });
  } catch (error) {
    say({ error: String(error) });
  }
});
// The test is gone.
process.on('disconnect', () => process.exit(0));
say({ ready: true });
