No changes needed.

## Checked

- **The cause is proven, with one limit.** I repeated it with my own temporary copy of the case (deleted): without the repair, a row committed by a second connection between the two reads gives the exact message of TS6BS15, `erp_client: expected Map{ …(6) } to deeply equal Map{ …(5) }`. By reading, client-functions, dispatch-role and hosting.test.ts do commit rows to the shared table. Which of them hit the red run cannot be known; the report says so.
- **No leak.** `platform_api.database_touch` is one `update` of one dedicated row and inserts nothing.
- **The repaired case is not weaker.** It still compares every row. With the repair, a foreign commit is green. With `database_touch` replaced inside the rolled-back transaction it is red each time:
  - without the `kind` condition
  - touching every row
  - touching only `main`
  - touching every dedicated row when a dedicated id is given (the last assertion)
- **The statement takes effect.** It is the first one after `begin` in `superuserOnPlatform`. The case updates only rows it inserted itself, so the snapshot brings no serialization failure from the known writers.
- **Item 3.** I searched the same files again for the registry, queue and catalog tables and read the riskier hits: fleet, isolation-probe, server-admin databases, fleet/databases, alert-rules, signin-rules, jobs, queue-next-work. I found no further whole-table comparison that another file can break. Not every one of the files was read in full.
- **Scope.** The only code changed is the one test file; no frozen path changed.
- registry-worker.test.ts three times: 9 passed each time. Typecheck and lint were not run again, as I changed nothing. No full verify and no K1, by the build's rule; `pnpm kpi:k1 --gate` exit 0 is the builder's reading.

## Findings, not changed

1. **Low, code of main:** packages/server/test/isolation/dispatch-role.test.ts:431 and 485. The report's table calls it "not a whole comparison", but it is a race of the same kind: the clean-up deletes every `drain` row of `jobs.workers` that appeared since the first read, so also a row another file added meanwhile. In a full verify it can take the row that packages/jobs/test/drain.test.ts:229 looks for. I did not see it fail, and saw no other K1 file that adds such rows to the shared database. These lines are the same on main, so the brief keeps them out of this step. Likely repair: give the pass a build of its own and delete by it, as drain.test.ts:196 does.
2. **Low, tests of main:** the builder's finding on the three role lists (experiments, experiment-figures, review-order41) is right by reading: pools.test.ts creates login roles `in role erp_client` or `erp_admin`, which inherit the right.
