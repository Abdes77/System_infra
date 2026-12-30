# TAB4S06b · `experiments.results`

## Outcome

Staff read the results of the last 90 days, newest first, in plain words, with the AI's reason beside them as the AI's words; of the platform, or of one tenant they name, whose record of the look is written first.

## Read

- autobuild/steps/TAB4-common.md; packages/server-admin/src/experiments/{result-text.ts,report.ts}; packages/server/src/experiments/{stored-figures,tenant-report,reading}.ts; autobuild/steps/TAB4-result-texts.md, sections 1 and 5
- autobuild/reports/TAB4S06a.review.md, `For later steps`: `watchedUntil` is not needed any more, contrary to the builder's report; `figures` holds the rows of the winner goal **and of `<goal>:missing`**, else no lead and no `why.missing` is told
- packages/server-admin/src/procedures/experiments.ts: `experiments.report` of track TAB2 and `lookInto`; packages/server-admin/src/procedures/experiment-proposals.ts

## Owns

- `experiments.results` in packages/api-contract-admin/src/contract.ts and its handler in packages/server-admin/src/procedures/experiment-proposals.ts; packages/server-admin/src/experiments/results.ts; packages/server-admin/test/experiments/results.test.ts; its entry in the exact lists of procedures (packages/api-contract-admin/test/contract.test.ts, packages/server-admin/test/{gate/gate,overrides/no-record-data,experiments/permissions}.test.ts) and in `READ_ONLY_PROCEDURES` (packages/server-admin/src/audit.ts)
- the guard of who opens a tenant: `experiments.results` in the row `tests_read` of docs/ARCHITECTURE.md, and in packages/server-admin/test/tenant-access/logged.test.ts wherever `experiments.proposals.list` stands (reason, request path, case of the log row, case as `admin`, fail closed with its count). Its case about experiment-proposals.ts counts the calls of `lookInto`, `opened` and `tenantHome` (three; four with yours) and names every import of that file from `../experiments/`: `results.ts` is a new one. Each grows by your entry, none is loosened
- one added function in each of packages/server/src/experiments/{stored-figures,tenant-report}.ts and packages/server-admin/src/experiments/report.ts; nothing there is changed. `resultReading` and `tenantResultInput` in packages/server/src/experiments/index.ts and in the exact list in packages/server/test/experiments/kinds.test.ts; `platformResultInput` in packages/server-admin/src/experiments/index.ts

## Interfaces

- **Who fills `ResultInput`.** `resultReading(stored: StoredFigures): { test; report; decided; figures }` in stored-figures.ts, from one reading, so that all four hold the same units. `decided` is null without `test.watchFrom`; else `reportFrom` on the same input with `state: 'waits'`, `outcome` and `endedAt` null, `watchFrom: null`, only the stages begun before `watch_from` **and only the `totals` of those stages** (`missingResults`, `missing` and `units` read every total they are given: 80 missing results of the watch would turn the winner into `too_early`), `droppedAt` null where it is not before it, `closed` null, and `now` = `watch_from`. `figures` stays whole: `resultText` picks the stages. `platformResultInput(testId, now)` in report.ts and `tenantResultInput(db, testId, now)` in tenant-report.ts read the row and answer these four members and no more; `unit` and `apply` are added by results.ts, for both homes, because `@erp/server` may not import `server-admin`.
- `unit` by a table in results.ts from the kind's `family` and `delivery`: `outside` is `try`; plan, price, offer `person`; text `company`; site `visitor`; automation `case`. A kind that is not registered: `case`.
- `apply` is null in this step: who put a winner into use is stored by track TAB3 (`experiment_applies`). TAB4S07b fills it; leave one function for it and name it.
- `experiments.results({ tenantId?, kind?, lang?, cursor?, limit? })`, `experiments.read`. Rows: tests that ended in the last 90 days, and those that wait for staff or are watched; no drafts, no running ones; newest first by the test's `id`, at most 20 a page. A row: scope, testId, kind, subject, name, state, outcome, endedAt, `lines: { code, text }[]`, `leads`, `aiReason: string | null` (of the proposal whose `test_id` it is).
- Without `tenantId` the platform's tests only; with it `lookInto` first, that tenant's tests and its own proposals only.
- A test whose report cannot be read is a row with the line `not_known`, not an error of the whole page. Reports are read at most four at a time and not inside a transaction.
- The name of a test of the AI is written by code (TAB4S04b), never by the model, so no sentence of the model is among `lines`.

## Done when

- results.test.ts on the real database: a test that waits, one ended 89 and one 91 days ago, an outcome each; paging over 60 tests while others end meanwhile: each once; the reason stands beside the lines and in none of them
- a test put into use and watched to its end tells the figures that decided, equal to what its report said in `waits` the moment before it was put into use in every member but `settledUntil` (that one comes from the units, those of the watch among them), and `undecided` may read `too_early` while units of the watch still wait, because `own.waiting` is one sum over all stages: no sentence depends on that difference, with a case for it; so also with 80 units of the watch whose result never came; the same with results that came in later for units of those stages: the text says what is true then
- no code moves a test to `waits` or `watching` before track TAB3: these rows are planted, as `storedPlatformTest` and `changePlatformTest` of packages/server/test/experiments/platform-tests.ts do and the tenant's tests beside them; `For later steps:` names one such case for TAB4M3, which tells it through the real moves
- the figures of three rows equal those of `experiments.report` for the same tests
- with `tenantId`: both records of the look are there before the first read; nothing of another tenant; the platform's list holds no tenant's test; `support` reads it, a role without `experiments.read` does not
- a page of 20 needs at most 1 s on the local database with 200 tests, measured in the report
- `pnpm test packages/api-contract-admin packages/server-admin/test/{experiments,coverage.test.ts,gate,tenant-access} packages/server-admin/test/overrides/no-record-data.test.ts packages/server/test/experiments` and `pnpm kpi:k2 --gate` pass
- docs/DECISIONS.md: that the alert of track TAB3 names the test by its id and links to nothing (the spec says it links), and that "only a test that waits is closed after 30 days" (the gate's words; `nextMove`, `declined`), read or not
- the three phases and one full `pnpm verify` exit 0

## Out of scope

- New alerts, mails, changing a report or a verdict.

## The gate

These commands and no others, from the repository root, in this order:

- `node autobuild/steps/tab4-checks.mjs needs TAB2`
- `node autobuild/steps/tab4-checks.mjs tests --count '6:packages/server-admin/test/experiments/results.test.ts' packages/api-contract-admin packages/server-admin/test/experiments packages/server-admin/test/coverage.test.ts packages/server-admin/test/gate packages/server-admin/test/tenant-access packages/server-admin/test/overrides/no-record-data.test.ts packages/server/test/experiments`
- `pnpm kpi:k2 --gate`
- `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md 'only a test that waits is closed after 30 days'`
- `node tools/verify.mjs --only typecheck`
- `node tools/verify.mjs --only lint`
- `node tools/verify.mjs --only check`
- `node autobuild/steps/tab4-checks.mjs verified TAB4S06b`
- `node autobuild/steps/tab4-checks.mjs report TAB4S06b 'Rule 14:' 'Settled details:' 'For later steps:' 'Findings:'`
