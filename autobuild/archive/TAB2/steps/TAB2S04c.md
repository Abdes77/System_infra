# TAB2S04c · The verdict, kept as an event, and the report

Needs in the tree: tracks TAB1 (as far as the chain session named a commit) and TAB7, both merged at the commits the chain session named. Prove it first: `node autobuild/steps/tab2-checks.mjs tree TAB1S07 TAB7`. Names quoted from TAB1 come from its briefs, written before some of its steps were built; they are to be checked against the code first; the code wins.

## Outcome

Any open or ended test of either home can be asked what its figures say (`reportOf`), and a function that a tick calls keeps the verdict and the counts of the split as events. Track TAB3 and the automations of part 44 build on the report; nothing here moves a test.

## Read

- autobuild/steps/TAB2-common.md; autobuild/steps/TAB2-figures.md, sections "The verdict" and "The report"
- packages/server/src/experiments/{reading,row,tenant-store,index}.ts; packages/server-admin/src/experiments/{store,measure,totals}.ts
- packages/db/migrations/platform/{4300_experiments,4310_experiment_totals}.sql
- packages/server-admin/test/experiments/figure-stories/verdicts.ts, figures-platform-home.ts, figures-tenant-home.ts

## Owns

- packages/server-admin/src/experiments/report.ts, packages/server/src/experiments/tenant-report.ts, index lines; the members `report`, `keep`, `kept`, `drop` and `end` in both figure homes and the group `verdict` in both story files; packages/server-admin/test/experiments/report.test.ts, packages/server/test/experiments/{tenant-report.test.ts,report-as-verdict.ts} (new)

## Interfaces

```ts
// platform
export function reportOf(testId: string, opts?: { now?: Date; db?: AuthDb }): Promise<TestReport>;       // unknown: ExperimentError not_found
export function figuresOf(testId: string, opts?: { db?: AuthDb }): Promise<readonly TotalRow[]>;          // summed over sources
export function openForVerdict(now: Date, opts?: { db?: AuthDb }): Promise<string[]>;
/** F11, F14, F15: keeps new counts and a changed verdict as events (origin `watch`), and says what it found. */
export function keepVerdict(testId: string, now: Date, opts?: { db?: AuthDb }): Promise<{ reading: Reading | null; kept: boolean }>;
// tenant
export function tenantReportOf(db: TenantDb, testId: string, now: Date): Promise<TestReport>;
export function tenantFiguresOf(db: TenantDb, testId: string): Promise<readonly TotalRow[]>;
export function keepTenantVerdict(db: TenantDb, commit: typeof commitChange, actor: Actor, testId: string, now: Date): Promise<{ reading: Reading | null; kept: boolean }>;
```

- **Read together.** Totals, counts, waiting units and the test's row are read in one statement or one `repeatable read` transaction: a goal's two totals read at two moments would hold other units, and `leadOf` then names no winner. `numeric` comes back as text: turn it into a number once, here.
- **The first 200, 400, 800** by `seen_at`, then `unit` (F11): `select … order by seen_at, unit limit <size>` and count per version; only for sizes `sizesToKeep` names, so a stage is read at most once per size. Show with 100,000 units of one test that this stays under a second; if it needs an index, it is a new migration in 4313 to 4319 on `platform.experiment_units` and its tenant twin only when the plan proves it.
- **Kept once.** Two calls at once keep one event: `keepVerdict` locks the test's row (`for share` is not enough) before it compares with the newest event. The row's `rev` does not change. An event's `detail` is at most 4,096 bytes: no leads in it.
- **The report is a verdict.** One helper of the tests (`verdictOfReport` in packages/server/test/experiments/report-as-verdict.ts, used by both test files) builds `{ state: report.verdict, winner: report.winner, drop: report.drop, leads: report.leads, leadsDiffer: report.leadsDiffer }` with the declared type `Verdict` of `@erp/experiment-rules`, without `as`. The two test files give it to TAB7's `nextMove` as `verdict`. Track TAB3 does exactly this; no name may differ.
- **After a drop** `keepVerdict` works the verdict out again although no total changed (F15): it never compares totals itself, it compares the verdict with the newest kept one. Until TAB3 drops versions, the figure homes set `droppedAt`, `dropCode` and a new `rev` on the test's row, and a new stage whose share is at `a`, as design 5.6 does. While `watching` the test's `watch_from` and `winner` decide what is read (F10).
- In the tenant a change is made only when there is something to keep (action `experiments.verdict`, audit `{ state, winner }`).
- **An ended test stands still** (figures file, "The report"): `keepVerdict` given a test that ended and has no `figures_closed` keeps that event once, with `ended_at` as its clock; `openForVerdict(now)` (and its tenant twin) answers the open tests and those that ended in the last 30 days without it, so that the tick reaches them. `reportOf` of an ended test never uses today's date. For `watchedBy: 'kind'` the report is exactly the same as for the engine's. A test without any total answers `too_early` with empty `leads`, never an error.
- A figure `@erp/experiment-rules` refuses is reported (`throttledReport`, the test's kind and the package's message, which names a path and no figure), `reading` is null, and nothing is kept; `reportOf` throws `ExperimentError` `invalid` with that path.

## Done when

- `node autobuild/steps/tab2-checks.mjs named 'platform FS11..17: |tenant FS11..17: |an ended test stands still|nextMove takes the report as a verdict' packages/server-admin/test/experiments packages/server/test/experiments` passes. The last title stands in both report test files, each for a winner, a version to drop, two leads that differ, and a test with `watchedBy: 'kind'`; `node autobuild/steps/tab2-checks.mjs types packages/server/test/experiments/report-as-verdict.ts` checks the types
- `report.test.ts` and `tenant-report.test.ts`: each value of `waitingFor`; an ended test asked on the day, 20 days later, and after `purgeUnits` took its units, with and without `figures_closed`: the same answer but for `settledUntil`; a kind that watches itself with handed-in totals of 300 sources; a verdict that stays the same keeps no second event; a drop without a new total keeps one; a watched test whose old stages say `winner` and whose new ones say worse; ten calls at once keep one; a slice of units committed while the report reads; a stage that jumps from 150 to 900 units keeps 200, 400 and 800; B's test through A's `TenantDb` is `not_found`
- `pnpm test packages/server-admin/test/experiments packages/server/test/experiments` passes; the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:` (for TAB3: how to get `drop`, `leadsDiffer` and `days` for `nextMove`)

## For the reviewer

Read `verdictOf`'s contract again and compare it with what these queries give when totals change while they run. Then act as TAB3: does the report say enough, and nothing wrong, for a test that waits, watches, or was just given a new stage?

## Out of scope

- Who calls it and when (TAB2S07a, TAB2S07b); the alert (TAB2S07a); anything that drops, applies or ends.
