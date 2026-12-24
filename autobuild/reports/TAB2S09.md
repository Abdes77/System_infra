STATUS: DONE

34 attack cases on the figures. No attack reached another tenant, and no finding is high. Two faults of the merge of TAB1 and TAB2 are repaired: one in the hourly job, one in a case of TAB1.

Verify: exit 0 in 1224 s
K1: 0 leaks (2627 cases, 0 failed; tenant tables covered 100 of 100; tenant procedures covered 225 of 225; tenant jobs covered 50 of 50). Before the repairs, on the merged tree: 2 failed cases of 2601.
K2: 100% (13003 of 13003 matrix cases pass, 0 fail)

Done when:

- `node autobuild/steps/tab2-checks.mjs attacks 1 9 packages/server/test/isolation/experiment-figures.test.ts packages/server-admin/test/experiments/figures-permissions.test.ts`: "attacks 1 to 9 each have a passed case". `passed 18` on the same files: "34 tests passed" (26 and 8).
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate`: the lines above. Of the K1 coverage: `tenant.experiment_totals` is the 100th table; `experiments.tenant-tick` is among the 50 jobs. K1's procedure count holds the tenant's procedures only, so `experiments.report` and `experiments.forecast` are not in the 225. They are called in attack 7 inside the K1 suite, and attacked in figures-permissions.test.ts outside it.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, run again after the full verify. `VERIFY-END exit 0 in 1224 s` (1,677 test files, 64,539 tests); only documents changed after it.
- No finding of this step is high, so `docs/security/findings.json` is unchanged; `node tools/checks/findings.mjs --report` passes, and so does `pnpm check:frozen`.

Attacks:

| Attack | What was tried | Result |
| --- | --- | --- |
| 1 | the six functions, `tenantReportAndFigures` and `tenantFiguresOf` with A's handle and B's running or ended test, in upper case too; one test id and the same unit names in both tenants, one after the other and at once; a commit of A handed in with B's handle; a person of the tenant as the actor; the baseline with B's test or tenant id as subject | refused: `not_found`, or nothing due; each tenant counts only its own; a person gets `ForbiddenError` |
| 2 | the job of A with events naming B and C, 601 due units under one id in all three, a platform test with the same id beside them; a run that must go on | only A moved. The second case found F1 |
| 3 | a tenant's id, its near spellings and a quote as `source`; one test id in three homes; an empty and a late message; a tenant's test on the platform and the reverse | no tenant's row reached, no source overwrote another, `not_found` across homes |
| 4 | B's subscription; a refund with A's subscription and B's invoice; `tenant_id`, `user_id` and `signed_up_at` as extra or swapped keys; one malformed item at each place; B's invoice again under A's subscription; the widest values, looking for a database error that shows a row | refused, or stored for the right company; the answer is two counts and names nobody. What is trusted: F3 and F4 |
| 5 | temporary tables, types and functions of the caller's own, as client and as admin; every verb on the table as client; the dispatcher; the grants from the catalog | refused; the real tables are read and written |
| 6 | 8 companies deleted while their invoice is stored in a loop; a person measured with the deletion at four moments | no platform table holds a deleted id; the person keeps the row and the right value |
| 7 | a mark in units, answers, sources and test names, a unique number in the figures, a kind that throws the mark, refused writes, a job that failed for good, all staff reads | found nowhere outside A, also while the queue was full |
| 8 | both app roles with B's `tenant_id`: select, lock, insert, upsert, update, move, delete, truncate; erp_client on `platform.experiment_totals` | 0 rows or 42501 |
| 9 | support; a role with every permission but `experiments.read`, and one with none; 20 reads at once; a record that fails in either half, with 10 reads at once; a test in a home that is not its own; sessions of the client app and of support | figures only for support, after one record per member and half; nothing else tells a figure |

I also planted five faults, one at a time, and took each out again: the order of the last two statements in `deleteTenant`, the raw error in a report of the job, the raw error of a kind, no check of the actor in `putTenantTotals`, a staff record that is not awaited. Each made a case fail. The raw error in the job's report was missed at first; attack 7 was widened for it.

Findings:

- F1, low, repaired: `experiments.tenant-tick` committed through `ctx.commit`, which records the event done with its first change. In a run begun by an event, the retry of a failed step and the continuation of a full slice were skipped, and the failure was never told. The hourly schedule sends no event, so production runs were not touched. Repair in `packages/server/src/experiments/tenant-tick.ts`; cases: `TAB1 attack 6` (it failed on the merged tree) and `TAB2 attack 2`, second case.
- F2, low, open: a platform test about companies would name its units by tenant id. `deleteTenant` leaves such a unit until 30 days after the test ends, and by rule M13 a company measured after its deletion counts as 0, though it had paid. I read this in the code and did not run it. No product kind has such units yet.
- F3, low, accepted: `revenue_put` trusts the subscription id. Whoever runs SQL as `erp_client` with another company's subscription id can store revenue for it, and `unknown` tells whether a subscription is a company's. No bill and no access depends on these rows.
- F4, low, accepted: a new line of a known invoice, sent under another subscription, goes to the company of that subscription, and a later refund takes the company of the invoice's first line. I read this in 4312; the case in the suite covers the same line sent again, not a new one. F3 and F4 stand in `docs/THREAT_MODEL.md` (CF-7), F4 also in `docs/DECISIONS.md`.
- F5, low, accepted: the report `bad_value` of a kind says how many units of a slice were wrong ("1 of 3 units"). It names no tenant and no test.

Deviations:

- `packages/server/test/isolation/experiments.test.ts` (TAB1) changed, though existing cases should stay. `TAB1 attack 8` expected three tenant tables of tests; migration 4311 makes four. The number and the title now say four, and the case plants a total for A and B so there is a row to copy. No check was removed. Its helpers moved to `experiment-tools.ts`, which both files use.
- The shared search for a mark now takes several marks and passes over a table that is gone when it looks: other test files drop scratch schemas meanwhile, which failed it once.
- `tenant-tick.ts` is not in the list of code to attack; F1 is there.
- `permissions.test.ts` (TAB1) gave its helpers to `staff-tools.ts` and `faulty-record.ts`; its cases are the same. `faulty-db.ts` got a switch for a refused commit.
- One row in `docs/THREAT_MODEL.md` and two lines in `docs/ARCHITECTURE.md`, not named by the brief.
- The two rows in `docs/KPI_LOG.md` are written by hand, as TAB1S11 has them: the K1 and K2 commands write only `autobuild/kpi.json`.

Flaky: `packages/server-admin/test/experiments/procedures.test.ts`, "answers 8 calls of each kind at once": failed in 1 of 3 runs of the experiments folders together, passed in the other two and in the full verify. It counts exactly 3 events per test and got 4. Probable cause, not proven: a platform tick of another test file keeps a verdict on its tests in the shared database. Not repaired, as it is not this step's test.

Rule 14: nothing generic; no search. The helpers of TAB1 and the revenue tests were reused.

Settled details:

- `revenue_put` stays as it is; no migration was needed.
- Attack 7 searches every table outside schema `tenant` in both databases, and all of B's tables inside it.

For later steps:

- A job that makes several changes in one run must not use `ctx.commit` for them. TAB3's watch gets the right commit through `judge`.
- F2 is for whoever builds the first kind whose units are companies.
- `dbFaults.commit`, `placesOf`, `statementsOn` and `attemptIn` (server tests), `staffMember`, `auditOf` and `recordFaults` (server-admin tests) are there for TAB3's attacks.
- For the reviewer: the frozen file of this track is `packages/db/test/contract/platform-api.test.ts`; this step did not change it.

Skipped: none.
