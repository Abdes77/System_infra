# TAB2S04a · From totals to a verdict: the pure part

Needs in the tree: tracks TAB1 (as far as the chain session named a commit) and TAB7, both merged at the commits the chain session named. Prove it first: `node autobuild/steps/tab2-checks.mjs tree TAB1S06 TAB7`. Names quoted from TAB1 come from its briefs, written before some of its steps were built; they (`TestRow` of row.ts) are to be checked against the code first; the code wins.

## Outcome

One pure file decides everything about figures that both homes decide the same way: what a measured value adds, when a unit is due next, what goes into `verdictOf`, and what the report says. The homes then differ in SQL only.

## Read

- autobuild/steps/TAB2-common.md, autobuild/steps/TAB2-figures.md (the specification)
- packages/experiment-rules/src/{contract,index,rates}.ts, packages/ads-signals/src/defaults.ts (`compareRates`, the least days)
- packages/experiments/src/types.ts; packages/server/src/experiments/{row,index}.ts
- packages/server-admin/test/experiments/figure-stories/{home,units,verdicts}.ts and ../figures-memory.ts (frozen)

## Owns

- packages/server/src/experiments/reading.ts, packages/server/test/experiments/reading.test.ts (new); its line in packages/server/src/experiments/index.ts; the dependency on `@erp/experiment-rules` stands in packages/server/package.json since TAB2S06c (add it, with its lines in `.dependency-cruiser.cjs` and pnpm-lock.yaml, only if it is missing)

## Do not change

- packages/server-admin/test/experiments/figure-stories/**, figures-memory.ts, figure-stories.test.ts, packages/experiment-rules, packages/experiments

## Interfaces

```ts
export const OWN_SOURCE = 'units'; export const SLICE = 500; export const ASK_AGAIN_MS: number; export const GIVE_UP_MS: number;
export interface TotalRow { goal: string; stage: number; version: VersionKey; n: number; sum: number; squares: number; hits: number }
/** F3: the goals in the order they are read. */
export function goalOrder(goals: readonly Goal[]): readonly Goal[];
/** F2, F5, F7: what one unit's answer means now. */
export function settle(input: { goals: readonly Goal[]; goalsDone: number; seenAt: string; value: number | null | undefined; now: Date }):
  { adds: readonly Omit<TotalRow, 'stage' | 'version'>[]; goalsDone: number; dueAt: string | null; bad: boolean };
export interface ReadingInput {
  test: TestRow; totals: readonly TotalRow[];                                   // summed over sources
  counts: readonly { stage: number; units: number; counts: Partial<Record<VersionKey, number>> }[];
  /** F8: the engine measures this test's units itself. Then: how many wait, and the oldest and newest `seen_at`. */
  own: null | { waiting: number; oldestWaiting: string | null; newest: string | null };
  /** Of an ended test: the event `figures_closed`, or the newest `verdict` event before the end. */
  closed?: { event: 'figures_closed' | 'verdict'; detail: Json } | null;
  now: Date;                                                                    // of an ended test: its `ended_at` counts, not this
}
export interface Reading { verdict: Verdict; days: number; complete: boolean; missing: Readonly<Record<string, number>>; tooManyMissing: boolean }
export function readingOf(input: ReadingInput): Reading;                         // F9 to F14
export function reportFrom(input: ReadingInput): TestReport;                    // section "The report"
/** F11: the sizes a stage has reached that are not kept yet. */
export function sizesToKeep(units: number, kept: readonly number[]): number[];
/** F2: the goal keys that cannot be measured. */
export function badGoalKeys(goals: readonly Goal[]): string[];
/** What `figures_closed` holds. */
export function closingDetail(input: ReadingInput): Json;
/** F9, F10: the whole input, so that a test can look at every member. Null for a goal of measure `rate`. */
export function verdictInputOf(input: ReadingInput): VerdictInput | null;
/** F15: whether the verdict is another one than the one kept. */
export function verdictChanged(kept: Json | null, next: Verdict): boolean;
```

`TestReport` is declared here as in design 7.4 with `drop` and `missing`; track TAB3 reads these names, so none may differ:

```ts
export interface TestReport {
  state: TestState; outcome: Outcome | null; verdict: Verdict['state']; winner: VersionKey | null; drop: Verdict['drop'];
  leads: Verdict['leads']; leadsDiffer: boolean; settledUntil: string | null; days: number;
  units: Partial<Record<VersionKey, number>>; missing: Readonly<Record<string, number>>;
  waitingFor: 'units' | 'days' | 'results' | 'staff' | null;
}
```

- No clock, no database. Never a rule of its own: `verdictOf`, `verdictOfRates` and `forecast` decide. A call that these packages refuse (they throw a `RangeError` or `TypeError` on a figure that cannot be) is not caught here: the homes report it.
- **`watching` is required** in TAB7's `VerdictInput`; it is not in design 7.2. Read the comments of `VerdictInput` in packages/experiment-rules/src/contract.ts, they are the contract: while it is true `challengers` is only the winner, `stages`, `uncut`, `guards[].stages` and `drawnCounts` hold only stages begun since the winner came into use, and `days` counts from then; otherwise `challengers` leaves out dropped versions and `stages` is all of the test, stages with a dropped version included.
- `verdictOf` refuses an unknown measure: a guard goal of measure `rate` is left out and named in a comment (no kind has one).
- `verdictOfRates` refuses `max_days` below the least days of `compareRates`; such a test gives `too_early` until its end, then `undecided`.

## Done when

- `node autobuild/steps/tab2-checks.mjs named 'FS02|FS04|FS11..17|watching sees only stages after watch_from|watching filters all four places|a dropped version leaves the challengers and stays in the stages|both totals hold the same units' packages/server/test/experiments/reading.test.ts` passes: the numbers of these stories, and beside them: goals with equal hours; a null at 6 days 23 hours and at 7 days; a value of −1, 0.5 for a share, 12.5 for an amount; a version dropped in the middle; a rate over 6, 7 and 28 days; `complete` with and without waiting units; every value of `waitingFor`; `settledUntil`; sizes 199, 200, 850 with some kept; an ended test on day 5, on day 20 and after its units are gone; goal keys of 72 and 73 characters and one with `:`
- `pnpm check:imports` exits 0
- the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:`

## For the reviewer

Compare each field of `VerdictInput` with the comments in contract.ts, above all the number of challengers after a drop, `watching`, the two totals and `days`. Which wrong mapping would no story and no test notice? Is there a decision here that belongs to `@erp/experiment-rules`?

## Out of scope

- SQL, ticks, what a verdict leads to (TAB3).
