# TAB2S03a · Results of units, on the platform

Needs in the tree: tracks TAB1 (as far as the chain session named a commit) and TAB7, both merged at the commits the chain session named. Prove it first: `node autobuild/steps/tab2-checks.mjs tree TAB1S07 TAB7`. Names quoted from TAB1 come from its briefs, written before some of its steps were built; they are to be checked against the code first; the code wins.

## Outcome

A slice of due units of one platform test is measured, and then added to the totals in one short transaction. A unit counts once, whatever is killed and however many ticks run at once, and nobody who signs up waits for it.

## Read

- autobuild/steps/TAB2-common.md; autobuild/steps/TAB2-figures.md, sections "Totals" and "Units"
- packages/server/src/experiments/{reading,kinds,row,index}.ts; packages/server-admin/src/experiments/store.ts (how this folder writes SQL and events)
- packages/db/migrations/platform/{4300_experiments,4303_experiments_functions,4310_experiment_totals}.sql (`experiment_unit_note` locks a visitor's row)
- packages/server-admin/test/experiments/figure-stories/{home,units,tell}.ts (frozen), ../platform-home.ts (TAB1's adapter), packages/server/test/experiments/measured-kinds.ts

## Owns

- packages/server/src/experiments/measure.ts (what both homes share), packages/server-admin/src/experiments/measure.ts (the platform's SQL), their index lines; packages/server-admin/test/experiments/{figures-platform-home.ts,platform-figures.test.ts,measure.test.ts} (new)

## Do not change

- packages/server-admin/test/experiments/{stories,figure-stories}/**, applied migrations, packages/experiment-rules, packages/experiments. A repair of 4310 is a new migration in 4313 to 4319.

## Interfaces

```ts
// packages/server/src/experiments/measure.ts
/** Asks the kind for the units of one goal; answers a value or null for each, with what was bad (F5). Never throws for a bad value. */
export function askKind(kind: TestKind, read: Reader, goal: Goal, units: readonly DueUnit[]): Promise<{ values: ReadonlyMap<string, number | null>; bad: number }>;
/** The settled units of a slice as one addition per goal, stage and version, in a fixed order. */
export function addsOfSlice(goals: readonly Goal[], settled: readonly SettledUnit[]): readonly TotalRow[];
// packages/server-admin/src/experiments/measure.ts
export function measurePlatformSlice(testId: string, now: Date, deps?: { db?: AuthDb; platform?: PlatformApi; limitMs?: number; size?: number }): Promise<{ settled: number; postponed: number; asked: number; more: boolean }>;
/** The registered kinds of a home that have `measure` (F8). */
export function measuredKinds(scope: Scope): string[];                          // packages/server/src/experiments/measure.ts
/** Open platform tests **of these kinds** that have a due unit now, the one that waits longest first; without `except`. */
export function dueTests(now: Date, limit: number, opts?: { except?: readonly string[]; db?: AuthDb }): Promise<string[]>;
```

- **Read** (no lock, no transaction held): the test (open, F8; else `{ settled: 0, … }`), the oldest due counted unit's `goals_done` and up to `size` (default and most: 500) due units with the same one. **Ask** the kind. **Write**, one transaction: lock exactly these units `for update skip locked`, keep those whose `goals_done` and `due_at` are what was read and whose test is still open, write the totals from them with one `insert … on conflict do update set n = t.n + excluded.n …`, update the units with one statement, commit. The totals' rows are written in the order of their key, so that two slices never wait for each other in a circle.
- **No row is locked while the kind is asked**: `experiment_unit_note` locks a visitor's row at signup and must never wait for a kind. The kind gets `{ scope: 'platform', platform: platformApi('admin') }`. It has `limitMs` (default 10,000); after that, or when it throws, nothing was written, and the error is thrown on with the test's kind as its only detail.
- A goal's own config decides everything (`capMinor`, `uncutCapMinor`, `afterHours`); the code names no kind.
- `more` is true when the slice was full. Two slices at once may ask for the same units; the second then finds them moved on and adds nothing.
- The filter by kind stands in the SQL of `dueTests` (`kind = any($1)`): every unit has a `due_at`, also in tests whose results are handed in, and those would stand at the head of the list for ever.
- No event is written per slice: totals tell it.

## Done when

- `node autobuild/steps/tab2-checks.mjs named 'platform FS01..07: ' packages/server-admin/test/experiments/platform-figures.test.ts` passes
- `measure.test.ts`: two slices at once over 1,000 units of one test (each unit once, no deadlock in 20 rounds); 20 slices of 10 units at once that overlap (the test counts how many asked for a unit another one settled: at least 20); a connection cut between the totals and the units; a kind that throws, one that is too slow, one that names strangers; a takeover (`experiment_unit_note` with `p_before`) while the visitor is being measured, both orders: one result; a signup that takes a visitor over while the kind is being asked, answered at once; a test that ends while the kind is asked; **100 open tests of kinds without `measure` or not registered, all due longer, do not keep the measurable one out of `dueTests` with `limit` 10**; the plan of the due query uses `experiment_units_due_idx` with 100,000 rows
- `pnpm test packages/server-admin/test/experiments packages/server/test/experiments` passes; the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:` (what TAB2S03b reuses)

## For the reviewer

Look for a way that one unit adds twice or never: an answer that arrives after the lock is lost, a unit whose test ends in the middle, equal `due_at` over two slices, a second goal due at the same moment. Then the comparison before the write: is everything that may have changed since the read compared? Can this slice stop a visitor from getting a version?

## Out of scope

- The tenant's units (TAB2S03b), who calls the slice (TAB2S07a), verdicts.
