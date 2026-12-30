// The job `config.state.report` (docs/design/part-12.md 2.30, track T12H): after every publish the
// tenant tells the platform which configuration version it has published and on which template
// versions, so that the staff pages need not open its database. It reports what is published when it
// runs, whatever its event says, and the platform keeps the highest version a tenant reported, so
// the runs may end in any order. What the staff side changes it reports itself.
import { getPublished } from '@erp/config/server';
import { platformApi } from '@erp/db';
import { defineJob, jobByName, onEvent } from '@erp/jobs';
import { reportPublished } from '../config-state.ts';

export const CONFIG_STATE_REPORT_JOB = 'config.state.report';

/**
 * Defines `config.state.report` and its event, unless this process knows the job already. Feature
 * `core`: a key of its own would start off, and no tenant would report.
 */
export function registerConfigStateReportJob(): void {
  if (jobByName(CONFIG_STATE_REPORT_JOB)) return;
  const job = defineJob({
    name: CONFIG_STATE_REPORT_JOB,
    queue: 'interactive',
    feature: 'core',
    // Staff see the version of a workspace that has not paid, too.
    account: 'records',
    handler: async (ctx) => {
      await reportPublished(platformApi(), ctx.tenantId, await getPublished(ctx.db));
    },
  });
  onEvent('config.published', job);
}
