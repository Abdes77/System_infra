# TAB4S03c · What earlier tests taught, and whether a test is worth starting

## Outcome

The question to the model holds what earlier tests of the subject showed and how long a test would take. A version that could not teach anything within the longest time becomes `too_few`: written down for staff, not started. Figures that cannot be read never count as "go ahead".

## Read

- autobuild/steps/TAB4-common.md; packages/server/src/experiments/propose/{ask,prompt}.ts; packages/server-admin/src/experiments/propose/{runner,home}.ts
- packages/server/src/experiments/{baseline,start-forecast,tenant-baseline,tenant-report,reading}.ts; packages/server-admin/src/experiments/{baseline,report,walk}.ts

## Owns

- packages/server-admin/src/experiments/propose/{taught.ts,worth.ts}, their use in runner.ts; packages/server-admin/test/experiments/propose/{taught,worth}.test.ts

## Interfaces

- Used from track TAB2: `baselineOf(kindKey, subject, { now, fallback?, goal? }): Promise<BaselineFigures>`, `reportOf(testId, { now?, db? }): Promise<TestReport>` (packages/server-admin/src/experiments); `tenantBaselineOf(db, kindKey, subject, opts)`, `tenantReportOf(db, testId, now)`, `draftForecast(test: { kind, goals, stages }, now, figuresOf): Promise<StoredForecast>` with `{ daysFor20, daysFor50, codes, at }` (`@erp/server/experiments`). `draftForecast` throws what fails; `startForecast` answers null, so it is not the one to use here.
- `worthStarting(home, kind, subject, share, now): Promise<{ go: true; forecast } | { go: false; codes: ('too_few' | 'no_forecast')[]; forecast: StoredForecast | null }>`: `go` only when `daysFor50` is a number and at most `kind.maxDays`. A null `daysFor50`, a throw, or no answer in 5 seconds is `go: false` with `no_forecast`; the 5 seconds are `answerOf(…)` of ../walk.ts, which is there for exactly this.
- **What a kind without a history gets here.** Baselines are asked for without a `fallback`, as the start itself does. Revenue of a platform kind that measures is read from the signups of the last 180 days. Every other goal, and every goal of a tenant, is read only from tests **of the same kind with the same goal** that ended in the last 180 days: without one there is no forecast and the proposal is `too_few` with `no_forecast`. That is not the end of it: TAB4S03d lets a kind give its own past figures, so that the AI starts first tests too. Keep the reading of the usual figures in one function of worth.ts, where that step adds them.
- After an answer that fits, `afterWritten` of the runner asks it and moves the proposal to `too_few` or leaves it `written`; TAB4S04b then puts it into its own order. Shares are `a` = 10,000 − share, `b` = share; until TAB4S04b gives the share it is 2,000.
- `earlierOf(home, kind, subject, now): Promise<EarlierTest[]>`: the last ten ended tests of the subject, from the report only (summed over sources): content of each version, outcome, units and leads. A test with fewer than 50 units in a version shows its outcome and no figure. **For a goal of measure `amount` the leads are shown only when each compared version also has at least 50 results that are not 0**, counted from `figures` of `platformResultInput` / `tenantResultInput` (for `decided` only the stages begun before `watch_from`): the report has no number of payers, and units × lead of a version with one payer is what that company paid. Never a name, a test id, a source, a staff id or a date. Of a test whose winner came into use the report covers only the watch; use the figures that decided: `decided` of what `platformResultInput` and `tenantResultInput` answer (TAB4S06b), null when no winner came into use.
- The forecast is shown to the model before it writes, as days, not as units of companies.

## Done when

- `TAB4 attack 10: …` figures that throw, that never answer, and `daysFor50: null`: `too_few`, for both homes
- `TAB4 attack 16: …` a platform test with totals of two sources that are tenants' ids, a name and a subject with a planted tenant's name, a goal with one paying company **in a test of 200 units a version** (under 50 units it would pass for another reason): the recorded request holds none of the ids, nothing of the name of the test, and no figure of that goal. The subject and the versions are what the kind gives: `For later steps:` tells TAB5 that a proposer's `subjects` and `current` name plans by key, never by a company's name, and that a plan made for one prospect is no subject
- a tenant's question holds its own earlier results and none of another tenant with a test of the same kind and subject
- the exact border: `daysFor50` equal to `maxDays` goes, one more does not
- `pnpm test packages/server-admin/test/experiments packages/server/test/experiments` pass
- a kind with a share goal and no ended test: `no_forecast`; with one ended test of the kind, on another subject too: a forecast; a revenue goal, no ended test, one paying company among signups older than the goal's time: a forecast; without a paying company: `no_forecast`. Each history that should give a forecast has at least 50 values in version `a`, or 50 signups older than the goal's time, else TAB4S03d turns these cases red
- docs/DECISIONS.md: "at least 50 units in each version" for a figure shown to the model; "no forecast counts as too_few" (the gate's words, both)
- the three phases and one full `pnpm verify` exit 0

## Out of scope

- Limits, making and starting a test; the texts for staff; past figures of a kind (TAB4S03d).

## The gate

These commands and no others, from the repository root, in this order:

- `node autobuild/steps/tab4-checks.mjs needs TAB2`
- `node autobuild/steps/tab4-checks.mjs tests --attacks '10,16' packages/server-admin/test/experiments packages/server/test/experiments`
- `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md 'at least 50 units in each version' 'no forecast counts as too_few'`
- `node tools/verify.mjs --only typecheck`
- `node tools/verify.mjs --only lint`
- `node tools/verify.mjs --only check`
- `node autobuild/steps/tab4-checks.mjs verified TAB4S03c`
- `node autobuild/steps/tab4-checks.mjs report TAB4S03c 'Rule 14:' 'Settled details:' 'For later steps:' 'Findings:'`
