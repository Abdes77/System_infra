// The jobs of the admin API (docs/design/part-02.md sections 2.7 and 10): staff jobs, named
// `staff.<…>`, on queue `staff`, run by the staff worker as `erp_admin` and queued with
// `enqueueJob` from staff code only. One file per job goes beside this one and is listed below.
import { configureJobs } from '@erp/jobs';
import { scrubSecrets } from '@erp/server/adapters';

/** Registers the staff jobs (none yet) and sets the scrubber of failure messages. Safe to repeat. */
export function registerStaffJobs(): void {
  configureJobs({ scrub: scrubSecrets });
}
