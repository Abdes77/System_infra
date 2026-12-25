# TAB4S03c · What earlier tests taught, and whether a test is worth starting

## Outcome

The question to the model holds what earlier tests of the subject showed and how long a test would take. A version that could not teach anything within the longest time becomes `too_few`: written down for staff, not started. Figures that cannot be read never count as "go ahead".

## Read

- autobuild/steps/TAB4-common.md; packages/server/src/experiments/propose/{ask,prompt}.ts; packages/server-admin/src/experiments/propose/{runner,home}.ts
- packages/server/src/experiments/{baseline,start-forecast,tenant-baseline,tenant-report,reading}.ts; packages/server-admin/src/experiments/{baseline,report}.ts

## Owns

- packages/server-admin/src/experiments/propose/{taught.ts,worth.ts}, their use in runner.ts; packages/server-admin/test/experiments/propose/{taught,worth}.test.ts

## Interfaces

- Used from track TAB2: `baselineOf(kindKey, subject, { now, fallback?, goal? }): Promise<BaselineFigures>`, `reportOf(testId, { now?, db? }): Promise<TestReport>` (packages/server-admin/src/experiments); `tenantBaselineOf(db, kindKey, subject, opts)`, `tenantReportOf(db, testId, now)`, `draftForecast(test: { kind, goals, stages }, now, figuresOf): Promise<StoredForecast>` with `{ daysFor20, daysFor50, codes, at }` (`@erp/server/experiments`). `draftForecast` throws what fails; `startForecast` answers null, so it is not the one to use here.
- `worthStarting(home, kind, subject, share, now): Promise<{ go: true; forecast } | { go: false; codes: ('too_few' | 'no_forecast')[]; forecast: StoredForecast | null }>`: `go` only when `daysFor50` is a number and at most `kind.maxDays`. A null `daysFor50`, a throw, or no answer in 5 seconds is `go: false`.
- After an answer that fits, `afterWritten` of the runner asks it and moves the proposal to `too_few` or leaves it `written`; TAB4S04b then puts it into its own order. Shares are `a` = 10,000 − share, `b` = share; until TAB4S04b gives the share it is 2,000.
- `earlierOf(home, kind, subject, now): Promise<EarlierTest[]>`: the last ten ended tests of the subject, from the report only (summed over sources): content of each version, outcome, units and leads. A test with fewer than 50 units in a version shows its outcome and no figure. Never a name, a test id, a source, a staff id or a date. Of a test whose winner came into use the report covers only the watch; use the figures that decided (`resultReading` of TAB4S06b).
- The forecast is shown to the model before it writes, as days, not as units of companies.

## Done when

- `TAB4 attack 10: …` figures that throw, that never answer, and `daysFor50: null`: `too_few`, for both homes
- `TAB4 attack 16: …` a platform test with totals of two sources that are tenants' ids, a name and a subject with a planted tenant's name, a goal with one paying company: the recorded request holds none of the ids, nothing of the name of the test, and no figure of that goal. The subject and the versions are what the kind gives: `For later steps:` tells TAB5 that a proposer's `subjects` and `current` name plans by key, never by a company's name, and that a plan made for one prospect is no subject
- a tenant's question holds its own earlier results and none of another tenant with a test of the same kind and subject
- the exact border: `daysFor50` equal to `maxDays` goes, one more does not
- `pnpm test packages/server-admin/test/experiments packages/server/test/experiments` pass
- docs/DECISIONS.md: at least 50 units for a figure shown to the model; no forecast counts as `too_few`
- the three phases and one full `pnpm verify` exit 0

## Out of scope

- Limits, making and starting a test; the texts for staff.

## The gate

These commands and no others, from the repository root, in this order:

- `node autobuild/steps/tab4-checks.mjs needs TAB2`
- `node autobuild/steps/tab4-checks.mjs tests --attacks '10,16' packages/server-admin/test/experiments packages/server/test/experiments`
- `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md '## Final build, track TAB4'`
- `node tools/verify.mjs --only typecheck`
- `node tools/verify.mjs --only lint`
- `node tools/verify.mjs --only check`
- `node autobuild/steps/tab4-checks.mjs verified TAB4S03c`
- `node autobuild/steps/tab4-checks.mjs report TAB4S03c 'Rule 14:' 'Settled details:' 'For later steps:' 'Findings:'`
