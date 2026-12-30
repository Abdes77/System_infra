STATUS: DONE

TAB4S06b, `experiments.results`. The page is built in packages/server-admin/src/experiments/results.ts, its input comes from `resultReading` (packages/server/src/experiments/stored-figures.ts) through `platformResultInput` and `tenantResultInput`; the handler is in packages/server-admin/src/procedures/experiment-proposals.ts.

## Done when

All cases are in packages/server-admin/test/experiments/results.test.ts (24 tests on the real database; every case below runs for the platform and for a tenant unless said).

- A test that waits, one ended 89 and one 91 days ago: "hold what waits, is watched or ended in the last 90 days, newest first" (a draft and a running one are not in it). An outcome each: "tell every outcome" (all eight). Paging: "are paged by id: 60 tests, others ending in between, each once". The reason: "stands beside the lines and in none of them".
- A winner watched to its end: "tell a winner in use by the figures that decided, whatever its watch brings". `decided` equals the report in `waits` in every member but `settledUntil`, also with 80 units of the watch that wait and later never have a result. Late results: "tell what is true now when results of the compared units came in late". `undecided` / `too_early`: "say the same of `undecided` and of `too_early` while units of the watch wait" (the sentences are equal).
  These cases bite: with one part of `resultReading` or results.ts taken out at a time (the filter of the totals, `now`, `droppedAt`, `state: 'waits'`, the leads of `decided`, the 90 days) each time at least one case per home failed. All were put back.
- No code moves a test to `waits` or `watching` yet: the rows are planted with `storedPlatformTest`, `changePlatformTest`, `plantTest`, `changeTenantTest`. The case for TAB4M3 is under "For later steps".
- The figures of three rows equal `experiments.report`: "hold the figures of `experiments.report`".
- With `tenantId`: "TAB4 results: a tenant is read after both records of the look, and it alone" (the log row of the tenant, the record of the look there and its staff audit row are there before the page is read; nothing of another tenant; no tenant's test in the platform's list; read as `support`). "TAB4 results: a role without experiments.read reads neither home".
- Speed: a page of 20 out of 200 tests, each of those 20 with 1,000 units, ten calls after each other in ms. Platform: 65 33 32 39 33 23 26 28 32 27. Tenant: 114 49 51 42 45 43 43 41 47 46. At most 0.12 s of the allowed 1 s. Measured with a scratch copy of the test file that is not in the tree, before the last change of results.ts (the table of units only).
- The tests: `node autobuild/steps/tab4-checks.mjs tests --count '6:packages/server-admin/test/experiments/results.test.ts' packages/api-contract-admin packages/server-admin/test/experiments packages/server-admin/test/coverage.test.ts packages/server-admin/test/gate packages/server-admin/test/tenant-access packages/server-admin/test/overrides/no-record-data.test.ts packages/server/test/experiments` -> `tab4-checks: 1682 tests passed, with every story, attack and count asked for`
- `pnpm kpi:k2 --gate` -> `K2: 100% (24545 of 24545 matrix cases pass, 0 fail ...)`
- docs/DECISIONS.md: `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md 'only a test that waits is closed after 30 days'` -> `docs/DECISIONS.md has 1 texts`; the line on the alert stands above it.
- `node autobuild/steps/tab4-checks.mjs needs TAB2` -> `TAB2 merged`. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` -> exit 0 each.
- The full `pnpm verify` was not run by me (TAB4-common.md: the track session runs it).

Verify: exit 0 in 4946 s

Rule 14: nothing searched outside the repository, nothing added, nothing copied: the step is specific to this product. In the repository I looked for a helper that runs a list a few at a time; there is none to import, so results.ts reads its page in groups of four. Reused: `resultText`, `fillText`, `reportFrom` through `storedReport`, `lookInto`, the cursors and the page by id of `experiments.proposals.list`, `throttledReport`.

Deviations:
- The table of units in results.ts does not name `company`: `no-crm-code` refuses that word in packages/*/src. The family `text` gets the one unit of the catalogue that no other family counts, the way result-text.ts does it since TAB4S06a. The check is not changed; "count people, companies, visitors, cases or tries by the kind of the test" holds every row of the table, so a new unit in the catalogue that would shift it turns red.
- `leads` of a watched test are those that decided, not those of the watch, so there they differ from `experiments.report` on purpose (docs/DECISIONS.md). The three rows compared above are not watched ones.

Skipped: none.

Settled details:
- `not_known` has the text of `done.unknown` with the code of the fault: the code of an `ExperimentError`, else `error`. So the catalogue got no new key. Its row keeps what the list read, with empty `leads`. The fault is reported by kind and code only. Any failure of one test's reading counts, a failed statement too; when the list itself cannot be read the call is an error.
- state, outcome and end of a row are of the same reading as its lines, because a test may end between the list and its report.
- A cursor of the platform's results, a tenant's results and the proposals are each refused by the others. The checks of tenant, kind and cursor are one function now (`askedOf`), used by `experiments.proposals.list` too, which answers as before.
- `lang` is not refused when unknown: the lines are then English.
- Exact lists that grew by this entry: contract.test.ts, gate.test.ts, no-record-data.test.ts, permissions.test.ts (`results` is among `READS`, so it runs through the attacks on reads as well), logged.test.ts (reason, request path, case of the log row, as `admin`, fail closed 6 -> 7, calls 3 -> 4, the import of results.ts; new: `resultsPage(` stands after `lookInto`, and results.ts opens no tenant), kinds.test.ts (`resultReading`, `tenantResultInput`).

For later steps:
- TAB4S07b: `applyOf(db, testId)` in packages/server-admin/src/experiments/results.ts answers null today and is asked for every row, of both homes (`db` null: platform). Read `experiment_applies` there; nothing else has to change for `done.appliedStaff`, `done.appliedAuto` and `done.undone`.
- TAB4S07c: the type `ExperimentResultRow` of `@erp/api-contract-admin`; `aiReason` and `name` are plain text; pages of at most 20.
- TAB4M3: tell "tell a winner in use by the figures that decided, whatever its watch brings" once through the real moves of TAB3 (waits, put into use, watched, ended) instead of planted rows. `resultReading` relies on the move into use writing `watch_from`, the start of the new stage and `droppedAt` of the other challengers as the same moment.

Findings: none
