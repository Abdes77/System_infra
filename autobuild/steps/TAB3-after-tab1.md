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
