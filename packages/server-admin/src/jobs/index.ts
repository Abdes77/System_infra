// The jobs of the admin API (docs/design/part-02.md sections 2.7 and 10): staff jobs, named
// `staff.<…>`, on queue `staff`, run by the staff worker as `erp_admin` and queued with
// `enqueueJob` from staff code only. One file per job goes beside this one and is listed below.
import { configureJobs } from '@erp/jobs';
import { reportError, withholdJobMessage } from '@erp/server';
import { registerTenantRestoreJob } from './tenant-restore.ts';

/**
 * Registers the staff jobs (`staff.tenant_restore.run`, TRST1S08) and sets the product's scrubber
 * of failure messages and its one error reporter, so no text of an error is kept or sent. Safe to
 * repeat.
 */
export function registerStaffJobs(): void {
  configureJobs({ scrub: withholdJobMessage, report: reportError });
  registerTenantRestoreJob();
}
