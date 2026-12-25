# TAB2S12 · Acceptance and documents

Needs in the tree: tracks TAB1 (as far as the chain session named a commit) and TAB7, both merged at the commits the chain session named. Prove it first: `node autobuild/steps/tab2-checks.mjs tree TAB1S09 TAB1S10 TAB1S12 TAB7`.

## Outcome

The track is measured on its final code and described: what each company paid and how it gets there, how a test gets its figures, what was not verified. This step measures and writes; it changes no code. A missed target is written down as missed.

## Since this brief was written (24 and 25 December 2026)

- main is merged up to 3ba862cac. The last reading before a deletion lives in `packages/server-admin/src/lifecycle/delete.ts` (phase `platform`), and migration 4314 adds `platform.deleted_signups`. Read `autobuild/reports/TAB2-merge-main.md`, `TAB2-merge-repairs.md` and both `.review.md` beside them: they win over older step reports, and their settled points, known limits and unverified items go into the documents and `Not verified:` as well.
- docs/ARCHITECTURE.md may hold text of this track from the repairs already: move nothing of another track; what is there is not said twice.
- KTB4-tick is measured again (`KTB_STEP=TAB2S12`): code changed since TAB2S11b.
- Slow commands: a KPI, a vitest run and the full verify each use the whole machine and the one test database, so they never run side by side; commands that only read files (licences, findings, frozen, e2e-gate) may.
- Add a line `P5 and P6 of part 44:` to the report: the file and the test that show, on this code, (P5) results handed in as totals for a platform test and for a tenant test, (P6) one call that answers better, no difference or not enough yet and stays valid asked daily (`reportOf`, `verdictOf`, KTB5 with its named limit). Say "not given" where no test shows it.

## Read

- autobuild/steps/TAB2-common.md, TAB2-money.md, TAB2-figures.md
- what the steps left behind, by this command and not by reading the reports whole: `grep -HE -A6 '^(Settled details|For later steps|Screen|Open check|Flaky|Findings|Repaired|Generator changed|Rule changed|Not measured at full size|Deviations):' autobuild/reports/TAB2S*.md`; open a report only where a line is not clear
- docs/ARCHITECTURE.md: the list of its `## ` headings and the section `## Tests of everything (track TAB1)`; docs/RUNBOOK.md `## Revenue from Stripe (track TAB2)`; docs/HUMAN_TODO.md item 43-2; the last section of docs/BUILD_REPORT.md; autobuild/UI_DEFERRED.md, its last section

## Owns (added lines and sections only)

- docs/ARCHITECTURE.md: a last section `## Figures of tests and revenue (track TAB2)`; docs/BUILD_REPORT.md: a last section `## Final build, track TAB2`; docs/DECISIONS.md: lines in `## Final build, track TAB2`; autobuild/UI_DEFERRED.md: rows *Figures inside One test* (`experiments.report`) and *Forecast* (`experiments.forecast`), step TAB2S12
- docs/RUNBOOK.md and docs/HUMAN_TODO.md: only what the final code makes wrong in this track's own section and in item 43-2, and each `Open check:` of the reports as a line under 43-2
- docs/KPI_LOG.md, autobuild/kpi.json, docs/acceptance/suites.json by the commands

## Do not change

- packages/**, apps/**, tools/**, e2e/**, root configuration, any line another track wrote. A failure is reported (`STATUS: BLOCKED`), not repaired.

## Interfaces: what each document says

- **ARCHITECTURE**: the row of revenue and who decides whom it belongs to; webhook, daily reading, command and the reading before a deletion, one way from an object of Stripe to rows; refunds that fail later; events that stay open; why the event is marked after the revenue and why a fault in the figures never keeps a company locked; what counts for a unit; totals, their two extra keys and their sources; settling a unit; the verdict and its events; the report; the ticks, how their steps share the time (`pace.ts`), what goes on at the next tick, why `closing` does not, and the index 4313; the functions and who may call them; tables with their restore treatment and what a tenant's deletion does; the measurements.
- **DECISIONS**, one line each, `- TAB2S12: …`, unless a step wrote it already, checked against the code: a refund carries its invoice's day of payment; several refunds may differ by one unit; the first invoice of a company comes with the daily reading; a deletion first reads the paid invoices that have no row, at most 10 seconds and never in its way; a failed refund has rows of its own; the daily reading goes over Stripe's events, not over lists; `revenue_put` takes no tenant or person; `revenue_of` and `revenue_workspaces_of` are for the staff role and stand outside the frozen list; `<goal>:missing`; the source `units`; the kind is asked before the units are locked; an ended test stands still through `figures_closed`; goal keys of at most 72 characters; no fleet alert for a tenant's missing results; an equal `seq` sets again; the verdict is worked out again also when a day has passed; **`TestReport` differs from design 7.4 by `drop` and `missing`**, because TAB3 builds the whole `Verdict` of `nextMove` from the report and cannot do so without the versions to drop, and because staff must see how many results never came (always its own line, whoever wrote about it before); where a baseline comes from; what TAB7's contract has beyond design 7.2 and how it is fed (`watching`, a new verdict after a drop, `hitShare`, `challengers`, `share` and `unitsPerDay` of the two versions compared); KTB 2 results, KTB 4 tick and KTB 10 are not in the acceptance list.
- **BUILD_REPORT**: what was built; that nothing changes for people using the app; the steps with status and commits; the KPIs with target, reading and verdict; `Not verified:` (real Stripe answers; no real kind has used the goals; `pnpm test:e2e` and the merge of `main` at closing; what a report named); the line `Deploy: migrations 4310 to 4312 and 4314 add tables and functions, 4313 builds an index concurrently, outside a transaction; no variable, no start-up check; the staff worker begins to read Stripe's events once a day when STRIPE_SECRET_KEY is set`.

## Commands, in this order

1. `pg_ctlcluster 16 main start`; `node tools/kpi/experiments.mjs --only KTB10 --gate`; `node tools/kpi/experiments.mjs --only KTB2 --part results --gate`; `pnpm kpi:billing --gate`; `pnpm kpi:k1 --gate`; `pnpm kpi:k2 --gate`; `pnpm kpi:k4 --gate` (the track adds migrations). Each in the background when it takes over nine minutes. `node autobuild/steps/tab2-checks.mjs reading TAB2S12 KTB4-tick` says whether the reading of TAB2S11b still stands; then copy its line into your report. When code changed since, measure again with `KTB_STEP=TAB2S12`.
2. `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`; `node tools/checks/findings.mjs --report`; `pnpm check:licences`.
3. The documents, then `node tools/verify.mjs --only check`.
4. One full `pnpm verify` through the script, as TAB2-common.md says: this is the acceptance run of the track. The gate reads its record and does not start it, because it takes longer than the 1,000 s a gate gives it, and that limit is never raised. Name its ten slowest files in the report (`node tools/test/count.mjs --slowest 10 .tmp/verify`). Closing and GitHub run it again on the merged code.

## Done when

- one full `pnpm verify` exited 0; the commands of points 1 and 2 exit 0; KTB4-tick has a valid reading, met or missed; every KPI has its row in docs/KPI_LOG.md
- the documents have the sections above, and `git diff` shows no line of another track removed
- `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` prints nothing
- the report has `Verify: exit 0 in <n> s`, `KTB10:`, `KTB2-results:`, `KTB4-tick:`, `KB3:`, `K1:`, `K2:`, `K4:`, `Deploy:`, `Not verified:` and `For the chain session:` (at most twelve lines, those of TAB2S11b's report and review among them: what TAB3, TAB4, TAB5, TAB6 and TADX must know; and whether TAB3 is in `main` already, because the one that merges second connects the watch and runs KTB 7 and KTB 8 with real figures)

## Out of scope

- Any repair or code; merging, `pnpm test:e2e`, the archive and the message "ready" (the track session).
