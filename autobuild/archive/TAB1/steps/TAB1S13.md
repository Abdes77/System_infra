# TAB1S13 · Acceptance and documents

## Outcome

The track is measured on its final code and described: what the engine does, how a later track makes a thing testable, what was not verified. This step measures and writes; it changes no code. A missed target is written down as missed.

## Read

- autobuild/steps/TAB1-common.md
- autobuild/reports/TAB1S*.md and *.review.md: the lines `Settled details:`, `For later steps:`, `Screen:`, `Flaky:`, `Findings:`, `Not measured at full size:`, deviations
- packages/experiments/src/index.ts, packages/server/src/experiments/index.ts, packages/server-admin/src/experiments/index.ts; the four migrations 4300 to 4303 and later ones of this track
- docs/ARCHITECTURE.md lines 17 to 60 and 108 to 145 (package table and import list), the list of its `## ` headings; the last section of docs/BUILD_REPORT.md; docs/HOWTO.md "Add an alert rule" (the form of a how-to); autobuild/UI_DEFERRED.md lines 1 to 30 and its last section; docs/KPI_LOG.md lines 1 to 8

## Owns (added lines and sections only)

- docs/ARCHITECTURE.md: a row for `packages/experiments` in the package table, its lines in the import list, a last section `## Tests of everything (track TAB1)`
- docs/HOWTO.md: a last section `## Make a thing testable`; docs/BUILD_REPORT.md: a last section `## Final build, track TAB1`
- docs/DECISIONS.md: lines in `## Final build, track TAB1`; autobuild/UI_DEFERRED.md: a last section `### Track TAB1 (the test engine), added by TAB1S13`
- docs/KPI_LOG.md, autobuild/kpi.json, docs/acceptance/suites.json by the commands; THIRD_PARTY.md only if a report names a copied file

## Do not change

- packages/**, apps/**, tools/**, e2e/**, root configuration, any line another track wrote. A failure is reported (`STATUS: BLOCKED`), not repaired.

## Interfaces: what each document says

- **ARCHITECTURE**: the words; the two homes; the three places of the code; states and moves (compare-and-set on `rev`, one event); the draw, and why it may never change; who got what (the stored row wins, takeover of a visitor's row); reading open tests (10 seconds, `readAt`); gates that refuse every real kind until track TAB3; switches and the feature key; the ticks and who fills them; what staff reading a tenant's test leaves behind; the import rule and the import check; tables with their restore treatment; the measurements.
- **HOWTO**, at most 40 lines: register a kind (`defineTestKind`, a worked example of a kind that does not exist, marked as such), what each member means, `exampleSubject`, which tests to run, that no real kind starts before TAB3 is in `main`, that only `arm.ts` may import `units.ts`, that a page's procedure never asks the engine, how to add a tick step.
- **UI_DEFERRED**, two rows in the file's columns: *Tests* (list and one test: `experiments.list`, `get`, `events`, `create`, `start`, `setShares`, `stop`) and *Off switch* (`experiments.switch`), step TAB1S13.
- **DECISIONS**, one line each, `- TAB1S13: …`, unless a step wrote it already: every line of this list, checked against the code: `checkTest` reads `delivery`, `watchedBy` and `state` beside the input; a dropped version gets no share again; the start's `rev` travels in `confirm.rev` and `opts.rev`; `setTenantShares`, the two `replace…Draft` functions and `openTenantTests` are names the design does not have; the lists carry `readAt`; the database's clock decides in `experiment_unit_note`; `goals_done` is a count; a taken-over visitor's row is no longer counted; `unique (test_id)` in `platform.experiment_index`; the types of limits stand in kinds.ts until TAB3; migration 4302 was made with the procedures; step TAB1S04b; `docs/contracts/tenancy.md` unchanged; the notice kind needs `notifications.inbox`; `noteTenantUnits` also answers what is stored; a start without a `rev` is refused in both homes; the index row is trusted by nobody who decides; the daily pass for tenants without the feature; KTB 1 to KTB 4 are not in the acceptance list.
- **BUILD_REPORT**: what was built; that nothing changes for people using the app; the steps with status and commits; the KPIs with target, reading and verdict; `Not verified:` (no real kind has used the engine; `pnpm test:e2e` and the merge of `main` are done at closing; whatever a report named); the line `Deploy: migrations 4300 to 4303 (and later ones of this track) add tables, functions and one staff permission; no variable, no start-up check; the feature key experiments.core is off, so no tenant job runs`.

## Commands, in this order

1. `pg_ctlcluster 16 main start`; `node tools/kpi/experiments.mjs --only KTB1,KTB2 --gate`; `pnpm kpi:k1 --gate`; `pnpm kpi:k2 --gate`; `pnpm kpi:k4 --gate` (each in the background when it takes over nine minutes). KTB 3 and KTB 4: `node autobuild/steps/tab1-checks.mjs reading TAB1S13 KTB3` (and `KTB4`) says whether the reading of TAB1S12 still stands. It does when no code changed since; then copy its line, value and verdict, into your report. When code changed (a merge of `main`), measure both again with `KTB_STEP=TAB1S13`.
2. `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`; `node tools/checks/findings.mjs --report`; `pnpm check:licences`.
3. The documents, then `node tools/verify.mjs --only check`.
4. One full `pnpm verify` as TAB1-common.md says. The gate reads its record; it does not start it, because it takes longer than the 1,000 s a gate gives it, and that limit is never raised. Closing and GitHub run it again on the merged code.

## Done when

- one full `pnpm verify` exited 0; the commands of point 1 for KTB1, KTB2, K1, K2 and K4 exit 0; KTB3 and KTB4 have a valid reading, met or missed, and each of the four a row in docs/KPI_LOG.md
- `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed` exit 0
- the documents have the sections above, and `git diff` shows no removed line in them
- `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` prints nothing; no file of this branch is under packages/experiment-rules
- the report has `Verify: exit 0 in <n> s`, `KTB1:` to `KTB4:`, `K1:`, `K2:`, `K4:`, `Deploy:`, `Not verified:` and `For the chain session:` (at most twelve lines: what TAB2, TAB3, TAB5 and TAB7 must know)

## Out of scope

- Any repair or code; merging `main`, `pnpm test:e2e`, the archive and the message "ready" (the track session).

## Noted during the run

- `docs/acceptance/suites.json`: TAB1S10 saw `frozen:reviewed` fail (the review of TAB1S11 did not exist yet, and the checkout was shallow) and put the older recorded pass back. That line is therefore not a reading of this track. Run the suite again here and record what it really gives, pass or fail; never copy an older result over a newer one. The checkout has its full history now.
- KTB 3 and KTB 4 were measured again by the repair step TAB1S12b; where this brief says "the reading of TAB1S12", that newer one is meant. If KTB 4 is still missed, every document says so.
- Write the miss of KTB 4 (10.61 ms at p95 with a fresh list, limit 10 ms; 3.21 ms with the kept list; 24.42 ms before the repair) in docs/BUILD_REPORT.md, in the report's `Not verified:` or `For the chain session:` lines, and as one finding `TAB1-F1` at the end of `autobuild/FINDINGS.md` with the next idea from "For later steps" of autobuild/reports/TAB1S12b.md (it needs `packages/db/src/platform-api.ts`). A second finding `TAB1-F2`: the lookup of `noteStaffRead` in `platform.staff_audit` has no index; a third, `TAB1-F3`: a tenant's test whose index writes all failed and whose tenant then loses the feature is not closed until the feature returns. Follow the form of that file; leave out a finding that is there already.
