# For the agent that compares the briefs after TAB1's merge (TAB3-session.md, point 2)

From TAB1 (9dc03220), for the brief comparison after its merge:
- packages/db/test/experiments-functions.test.ts has EXPERIMENT_TABLE_RIGHTS: one line per new platform.experiment* table (S02a's four), with the rights of erp_client.
- arm.ts (S06a, S06b): note the visitor (drawUnit with the visitor's unit) before a version is shown; do not note that visitor again after the takeover by before + userId. Details: autobuild/reports/TAB1S07.review.md on that branch.
From S02a's report: four cases of the frozen sql-isolation.test.ts pass their 5 s limit under pnpm test:split only with a longer one; not measured without the new table. -> autobuild/FINDINGS.md
From TAB3S03a.review.md: applyRefusal does not know versions dropped by a touch; whoever applies (S08a, S08b) must refuse them; notes there for S04 and S07.
From TAB3S01.review.md ("For later steps"), tests of their own are needed, because no story tells them:
- `decide` on a running test (the design allows it; the memory home refuses it and is no pattern): S10a.
- a tick over a test that runs or waits: S09a, S09b.
- a wanted return in a tick when something else is in use by now (the memory home leaves the test `watching`; design 7.6 and Q43.309 decide): S09a, S09b.
- a limits list saved between showing the amounts and the confirmation (`rev` is the draft's): S04.
From autobuild/reports/TAB3S02a.independent.md (nothing at MUST; 4320 to 4322 are never edited). The comparing agent puts each into the brief of the step named, after checking it:
- findings 1, 4, 5, 6: S02c (4323: a touch never counts on another owner's row; `for key share` on the tenant, touches deleted after the tenant; the rows of tenancy.md §3 and THREAT_MODEL CF-8).
- findings 2, 3: S08a and S08b (additive migrations from 4325: the two checks on wrong apply rows, the two indexes S10a and S10b read by), with experiment-policy-tables.test.ts following as strictly.
- finding 7: S03c (its tests and the planted rows of experiment-policy-functions.test.ts in the one lock order).
TAB1 at 715c57ccf: S01 to S08 built, but S03, S04, S06 are reviewed only by TAB1S11, so nothing was merged before that review.
