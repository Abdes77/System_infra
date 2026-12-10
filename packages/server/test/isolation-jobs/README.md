# Isolation inputs of the jobs

`packages/server/test/isolation/jobs.test.ts` has one case per registered job, titled
`tenant job <name>: …`: the job runs for tenant A while tenants B and C hold marked rows, and
nothing of B or C is read into what the job produces or changed by it. K1 (`pnpm kpi:k1`) fails
while a job of `registerServerJobs()` or `registerStaffJobs()` has no such case.

The jobs that have no case of their own in that file (every `on.<key>` job made from an entry of
`outboxHandlers`, and the staff jobs `staff.<…>`) get their case from an entry here. Without an
entry the suite has the failing case
`tenant job <name>: has an entry in packages/server/test/isolation-jobs`, which K1 does not count
as a case of the job.

## How to add an entry

1. Add a file named after the group of the job (`records.ts` for `on.records.*`), or add to the
   group's file. It exports `jobs`, typed `JobInputs` of `./types.ts`, keyed by the job's name:

   ```ts
   import type { JobInputs } from './types.ts';

   export const jobs: JobInputs = {
     'on.records.created': {
       // A valid event of A, and the same event naming B's and C's ids.
       events: ({ a, b, c }) => [
         { topic: 'records.created', payload: { recordId: a.recordId } },
         { topic: 'records.created', payload: { recordId: b.recordId } },
         { topic: 'records.created', payload: { tenantId: c.tenantId } },
       ],
       // Optional: what the job produced outside the tenant tables, read after the run.
       produced: async () => [],
       // Optional: puts tenant A (its own rows only) into the state in which a run has an
       // effect, before the events are written.
       prepare: async () => {},
     },
   };
   ```

2. Run `pnpm test packages/server/test/isolation/jobs.test.ts`; the case
   `tenant job <name>: …` must pass.

The case writes the events into tenant A (staff jobs as the admin role), runs A's jobs with
`runJobsUntilIdle`, and fails when a run was for another tenant, the job did not run or ended
with an outcome the entry does not allow (`outcomes`, default `done`), what the entry's
`produced` returns holds B's or C's mark or ids, or any row of B or C changed.
