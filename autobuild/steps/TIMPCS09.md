# TIMPCS09 · Acceptance and documents

## Outcome

The finished track is proven by one whole `pnpm verify` and its KPIs, and whoever comes next finds in the documents what was built, how a client uses it and what is owed.
No code changes in this step.

## Read

- autobuild/SPEC.md (Q40.527); autobuild/steps/DIFFERENCES.md; the reports of all steps before in autobuild/reports/ (TIMPCS01 to TIMPCS08, with 04a, 06a, 07a) and their reviews
- packages/server/src/intake/{setup,setup-wishes,setup-settle,template-setup}.ts; packages/api-contract/src/contract/intake/setup.ts
- docs/ARCHITECTURE.md: "Set-up proposals of an import (track TIMPCB)"; docs/BUILD_REPORT.md: the last section (the model); docs/KPI_LOG.md: the last five rows

## Owns

- docs/ARCHITECTURE.md, docs/BUILD_REPORT.md, docs/KPI_LOG.md, docs/DECISIONS.md: added lines only, but for "Left to TIMPC and the builder" and the sentence "nothing calls it yet" of TIMPCB's section, which are now out of date
- docs/acceptance/** and autobuild/kpi.json: only what `pnpm accept:run` and the KPI commands write themselves

## Do not change

- All code, tests, templates and tools, and lines other tracks wrote. A defect: `STATUS: BLOCKED` with the case. No row in `autobuild/UI_DEFERRED.md` (`autobuild/CHAIN_D.md`, difference 5, wins over the spec).

## Interfaces

**The order:** 1 to 5, then the documents, then the whole `pnpm verify`, last and detached (below). It stands for the spec's `accept:run --only verify`, which stops at 1,000 s (D28), and covers
what the reviewers changed after the earlier runs. Run one after the other, tenants pruned before 2 and 3 as below:

1. `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`. In a shallow clone first `git fetch --unshallow --no-tags --refmap= origin main`.
2. `pnpm kpi:k1 --gate`; 3. `pnpm kpi:k2 --gate`; 4. `pnpm test packages/server/test/intake/setup.test.ts packages/server/test/intake/setup-back.test.ts` (KIMP44 and the way back).
5. `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'`, which must print nothing.

Then the documents:

- **docs/ARCHITECTURE.md**, a new last section `## The set-up of an import project (track TIMPC)`, 50 to 80 lines: the way of a client call by call, with what it does at each refusal and after a cut; the table and why its lock is `revision`; what the person sees and what `setupOps` sees; the order in `ops`;
  settling, the versions and `undo`; what a restore does to it; the hints of a template; the limits; what is left to TIMPS (reads `leaveOut`), TIMPVW (fills source info), TIMPCW (`no_setting_yet`).
- **docs/BUILD_REPORT.md**, a new last section `## Final build, track TIMPC`: one paragraph; steps; commands with results you read yourself; measures (K1, K2, KIMP44; the others "not run", with the reason); what is not verified, with **the load with `leaveOut`** by name (Q40.521: TIMPS proves it); findings of TIMPCS08 and their state.
  For the seconds of the whole verify write `VERIFY_SECONDS`, once: the track session puts the number of the log there. The first cell of a row is never a bare suite, KPI or
  requirement id (`node tools/checks/report.mjs` reads such rows): write "`pnpm verify`", "KIMP44 the whole way".
- **docs/KPI_LOG.md**: rows for K1, K2 and KIMP44 with date, `TIMPCS09`, the printed reading and the command.
- **docs/DECISIONS.md**, under "Final build, track TIMPC": a line for each of D1 to D38 that changed something against the design and is not there yet, and the default decisions P2 to P5, P9, P11, P12, P24, P25 with one reason each.

The report has these labels, for the closing: `KIMP44:`; `Deploy:` one additive migration, tenant `4010_intake_setup.sql`, no new variable, no start-up check (compare with `git diff origin/main...HEAD`; `.env.example` must be as in main); `Deleted files:` with the output of 5; `For the chain session:`; and `Screens owed:` with three entries, each with the
procedures and which existing blocks and settings of `@erp/blocks` would show it before anything new is made (blocks first):

- *What your workspace lacks*: items by record type; add, use an existing one, leave out; what needs another right; one button that applies, publishes and settles; publishing issues in plain words.
- *Take the set-up back*: only when possible, else why not. *Pages for a new record type*: after publishing, offer the builder's "make pages".

## Working on this machine

- It has 4 processors and 15 GB. Split slow commands that do not depend on each other and share no database, port or output file, and run
  them side by side in one call. `node autobuild/steps/timpc-checks.mjs static` does so for typecheck, lint and check (about 90 to 180 s). Two vitest runs may not
  (one test database). Every check still runs as often as planned. A script you write to measure or check ends within about a minute.
- `pg_ctlcluster 16 main start` first. Format: `pnpm exec biome check --write <paths>`.
- A test file that changes something process-wide (environment, a registry, module mocks) undoes it at its end, as `whole-path.test.ts` does.
  Never touch `tools/test/count-baseline.json`; name a renamed test in the report under `For the chain session:`.
- **The whole `pnpm verify` comes last and you do not wait for it**: it takes 2,300 to 4,300 s here. First everything of "Done when". Then count the tenants of `erp_test` (`platform.tenants`), run
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, `vacuum analyze` the database, count again; both counts go into the report.
  Then write the report, with `Log: /tmp/TIMPCS09-verify.log` and, alone on a line, `Verify: runs`. Then start the run, with nothing heavy beside it, and end:
  `setsid nohup node autobuild/steps/timpc-checks.mjs whole TIMPCS09 > /dev/null 2>&1 &`. This is your leave for one command after the report (RULES rule 13). Change no file after it.
  The track session waits, writes `Verify: exit 0` when the log says so, and runs the gate. Never write that line yourself.
- **After a red run** you are a fresh builder and get the failing part of the log. A failure this step caused is yours to repair. A time limit outside the
  step: run that file alone and say so in the report. Then end as above, with a new whole run.
- **Reviewer:** never a whole `pnpm verify`. Changed code: the tests of "Done when", then `static`, and in the review the line
  `Verify: tests of the changed parts, typecheck, lint, check exit 0` and a list `Changed after the whole run:` with the path of every file you changed or added (the next
  step's run covers them). Changed only `docs/`: `Verify: documents only, check exit 0`. Changed nothing: neither.
  For each refusal ask: would its test still pass without the check it names? Take it out once, see the test fail, put it back.
- The report has `Rule 14:` (what was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).
- **Reviewer of this step:** compare every statement of the new sections with the code and every number with its command.

## Done when

- the five commands ended as described
- `node tools/checks/kpi-log.mjs KIMP44`, `node tools/checks/findings.mjs --report` and `pnpm check` exit 0 (no code changed, so `static` is not needed)
- the whole verify is started last and the report says `Verify: runs`
- both sections exist, and that of ARCHITECTURE names `intake.setup.ops`, `revision`, `setTemplateSetup`, `not_published`, `undo`, `KIMP44`
- the report has the labels named above

## Out of scope

- Any code. The browser suite, archiving, the merge of `main` and the "ready" message belong to the track session.
