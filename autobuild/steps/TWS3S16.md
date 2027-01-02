# TWS3S16 · Measuring visits at scale (KWS12)

## Outcome

Ten million page views of 5,000 companies become visits through the real queue, each exactly once though jobs are killed and strangers flood; and it is known how long a company waits and whether anybody's workflows wait longer for it.

## Read

- autobuild/SPEC.md, "KPIs of this track", Q45.306, Q45.310; docs/design/part-45.md section 11
- tools/kpi/sites.mjs (a file that throws ends with exit 1, with or without `--gate`; a missed target only with it), sites/lib.mjs, kws9-crash.ts and kws9-load.ts; tools/kpi/jobs.mjs (how the queue is measured)
- packages/server/src/sites/visits/ fold.ts, keep.ts, jobs.ts; packages/server/test/sites/visits/ fold.test.ts (the second way of counting), fold-flood.test.ts

## Owns

- tools/kpi/sites/kws12.mjs, kws12-*.ts (new); tools/kpi/test/sites-visits.test.ts (new: 10,000 beacons of 20 companies, in `pnpm verify`); docs/KPI_LOG.md and autobuild/kpi.json (the command), docs/DECISIONS.md (end)
- repairs in packages/server/src/sites/visits/** and an index in a new migration 4526, if the measurement asks for one, with its case

## Interfaces

From the steps before: FOR THE REVIEWER (2 January 2027): judge with this step the repair that came after GitHub's run, commit 03e9664f24bba6c49dfe2fb99a8762aecc23c6aa (`git show 03e9664f24bba6c49dfe2fb99a8762aecc23c6aa`; report autobuild/reports/TWS3-repair-kws12.md): the free space of a database that runs elsewhere, the small run that puts a lost event forward, the text `rate_limited`. And autobuild/handoff/TWS3/github-green.sh, by which the gates of this track ask GitHub for a whole green run in place of a local one (order 1574; autobuild/SPEC.md, "Shared runs"): can it ever say green for code that was not tested whole?

From the steps before: THIS STEP IS BUILT ALREADY, by a session of chain F (order 1596): f5e0f95ca102c5ee6f3d6077443b0d24e5bb7c35 on origin/claude/final-build-tws3-f-2, reviewed there. The orchestrator has taken its commits in before you start; chain F's report and review stand in the tree as autobuild/reports/TWS3S16F.md and TWS3S16F.review.md (this tool deletes TWS3S16.md when it issues the step: write your own). Your work: (1) see that it fits the present code: the checks of this step, and `pnpm test tools/kpi/test/sites-visits.test.ts packages/server/test/sites/visits`; repair what the merge of main or S12 changed under it. (2) Ruling of the coordinator (order 1598): the target stays 5 s, the reading stays NOT MET, it holds nothing up; write the cause with its numbers into autobuild/FINDINGS.md (id TWS3-F1, weight low, open, for chain A: the wait lies in the queue of packages/jobs). (3) Your own report TWS3S16.md begins with STATUS, names TWS3S16F.md as the report of the measurement and says what you ran and found. Do not measure 10 million again. (4) **Words for the refusals (Q45.317), moved here from S13**, so that nobody ever sees a raw code, with or without the screen: `sites:reasons.<code>` in packages/i18n (namespace `sites` in init.ts and locales/en.json, what `pnpm i18n:test-language` writes) for every code of Q45.317 and for `rate_limited` (ONE text, true for a wait of a minute and of an hour), one or two plain sentences that say what to do next. `siteReason(error)` in apps/client/src/views/websites/reason.ts gives the key, or the general one for a code it does not know. packages/server/test/sites/reasons.test.ts takes the codes from the types and from every reason the procedures of the websites can raise (packages/server/src/procedures/sites.ts `siteAnswer`, sites/store.ts `SiteStoreErrorCode`, sites/images.ts `SitePictureErrorCode`, and what TWS12 and TWS1's repairs added), so that a new code without a text turns it red; `site_not_a_person` is left out with its reason. Texts main has already for a code stay as they are and are used. A check that refuses a helper without a caller: put it where the first caller will be and say so; no screen here. These files are this step's own beside those below.

From the steps before: the question which companies have page views (`among`) took about 4 s in a pass of 5,000 companies, every minute (S09), and it may use a quarter of what is left of the cron drain where no worker runs (its review). Measure it beside the fold: how many companies one database can hold before the rest get a job without a question.

From the steps before: Measure after an `analyze` of the tables: without statistics the join of `insertBeacon` read all 200,000 visitors (53 ms), with them it took 0.1 ms (S02).

1. The rows are made in the database (`generate_series`, by company, the share of small and large ones written down), in a database of the run, and taken away again, also after an error. It states the disk it needs before it starts, and stops with a clear word when it is not there.
2. **Through the real queue**: the schedule finds the companies (`among`), `bulk` runs the jobs in four processes, at least 200 are killed at a random moment, beacons go on arriving. Beside it a steady stream of automation jobs, once with and once without the folding: their waiting time in both.
3. **A hostile flood** at five sites: visitors who send all they can, invented sections, links and versions, beacons of visitors who are gone, and at the route one /56 and one /48 that send all they can while strangers from elsewhere visit: every message of a stranger within the site's share is written. The sums stay below the ceiling of Q45.306, the other companies' times do not move.
4. **Correctness is hard**: every beacon in exactly one visit or dropped for a named reason, every event once in the sums, counted by the simple second way in SQL over the saved input. A miss **throws**, so the command ends with exit 1 also without `--gate`.
5. **Speed is recorded**: p50, p95 and the largest time of a company and tick, the longest single change (a withdrawal waits for it), the wait of the automation jobs, the hourly pass on the same rows. A p95 above 5 s is written as target missed, in docs/KPI_LOG.md and in the report as NOT MET with the largest cost found; it stops nothing and no target is lowered.

## Done when

- `KWS_STEP=TWS3S16 node tools/kpi/sites.mjs --only KWS12` exits 0, **without** `--gate`; the reading, the time of the whole run and the machine are in the report.
- `pnpm test tools/kpi/test/sites-visits.test.ts packages/server/test/sites/visits` passes, the first in under 60 s.
- `node tools/checks/kpi-log.mjs KWS12` exits 0; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass.
- **A repair in a package**: the report names the packages, and the line under "After the review" that says so is run too.

## For the reviewer

You did not see the work. Is the input like life: visitors who come back, late rows, one company with a tenth of everything? Does the kill hit inside the transaction? Count a sample of 1,000 beacons by hand in SQL. Plant a beacon counted twice: does the command end with 1 without `--gate`?

## Out of scope

The speed of the pages (KWS5 of TWS1).

## Do not change

packages/server/src/images/**, packages/server/src/knowledge/**, packages/server/src/auth/**, packages/server/src/middleware/stage.ts, packages/server/src/sites/door/** (but what "Owns" names), tools/kpi/sites.mjs, tools/build/site-script.mjs, packages/site/**, docs/contracts/**: other tracks own them. A test that is wrong there is reported under `For the chain session:`, never worked round. TWS1 (steps S11 to S13) and TWS8 (forms) are built at the same time: into a list several tracks share goes one line, in the order of the key; everything else goes into files of our own.

## Proving it

- **Never start `pnpm verify`, as builder or as reviewer.** "Keep `pnpm verify` passing" in your instructions means: break nothing it checks. The orchestrator runs it once, after the review.
- `pg_ctlcluster 16 main start` before any database command. Made-up people and companies under `.example.test`. A new test file that changes process-wide things (environment, modules, clocks) needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation files. Own experiments use the database `erp_test`, never `erp_dev`.
- Red now and then without a reason of this step (order 1278, the keeper repairs both in main): brand-pictures.test.ts with `picture_broken`, after a file that left `--expose-gc` on; one case at its 5 s limit while door-marks.test.ts holds connections. Run such a file alone and name both results. Never loosen, skip or raise a test, a check or a limit.
- Existing code first (builder rule 14): the table **Used:** of autobuild/reports/TWS3S01.md names what is there; add what you found. Everything here is this product's own; search outside only when a generic piece turns up.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS3S16: ` (a `CONTRACT` line as the command prints it). The report has `Used:`, `Deviations:`, `Skipped:` and `For the chain session:`.
- The reviewer runs the step's tests, follows each new function to all its callers, and lists what was run and what was only read. If anything outside autobuild/ and docs/ was changed, the first line of the review report says so.

## After the review

**This paragraph wins over what follows (2 January 2027, order 1574 and the order of steps S16, S17, S13).** No run here: the code is proven by GitHub's run on the state this step was built on, which holds S12, main and the commits of chain F; the gate asks for it. 

Run once by the orchestrator after the review ended, on the final code (autobuild/SPEC.md, "Gates"): **From 2 January 2027, order 1574:** a whole green run of GitHub on the commit that closes TWS3S16 stands for `pnpm verify` and the package tests; the gate of TWS3S17 asks GitHub for it (autobuild/handoff/TWS3/github-green.sh) and does not close before. Here runs only `KPIS=1 bash autobuild/handoff/TWS3/after-review.sh TWS3S13 TWS3S16`, the KPI commands of these steps. Instead of: `bash autobuild/handoff/TWS3/after-review.sh TWS3S13 TWS3S16`, one shared run of these steps when the last of them is reviewed (order 1214), always with the whole `pnpm verify` in place of the package tests below. **Neither builder nor reviewer runs these or writes their line `Package tests: …`**; of the tests of other packages they run what their change can reach.

  - `pnpm test tools`
  - `P=HEAD; [ -n "$P" ] && git diff --quiet "$P" -- packages/server/src/sites/visits packages/jobs/src tools/kpi/sites && [ -z "$(git ls-files -o --exclude-standard -- packages/server/src/sites/visits packages/jobs/src tools/kpi/sites)" ] || KWS_STEP=TWS3S16 node tools/kpi/sites.mjs --only KWS12`
  - `P="$(git log --format=%H --grep='^TWS3S15: review' -1)"; [ -n "$P" ] && git diff --quiet "$P" -- packages apps && [ -z "$(git ls-files -o --exclude-standard -- packages apps)" ] || pnpm test packages/db packages/jobs packages/site packages/server packages/server-admin apps/admin apps/client apps/portal apps/site apps/worker apps/workspace tools`
