// The names of every job the product registers, for K1 (`tools/kpi/k1.mjs`): the jobs of
// `registerServerJobs()` (the `on.<key>` jobs of `outboxHandlers` included) and of
// `registerStaffJobs()`. Loaded through tsx, as `tools/contract/current.mjs` loads the contracts.
// The registry of `@erp/jobs` is the one both register into: the packages resolve to these files.
import { registeredJobs } from '../../packages/jobs/src/index.ts';
import { registerServerJobs } from '../../packages/server/src/jobs/index.ts';
import { registerStaffJobs } from '../../packages/server-admin/src/jobs/index.ts';

/** Registers the product's and the staff jobs in this process; their names, sorted. */
export function jobNames(): string[] {
  registerServerJobs();
  registerStaffJobs();
  return registeredJobs()
    .map((job) => job.name)
    .sort();
}
