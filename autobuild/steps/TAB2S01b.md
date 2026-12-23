# TAB2S01b · Stories first: units, totals and verdicts

Needs in the tree: tracks TAB1 (as far as the chain session named a commit) and TAB7, both merged at the commits the chain session named. Prove it first: `node autobuild/steps/tab2-checks.mjs tree TAB1S04b TAB7`. Names quoted from TAB1 come from its briefs, written before some of its steps were built; they are to be checked against the code first; the code wins.

## Outcome

17 stories say, with numbers worked out by hand, what the totals of a test hold after its units were measured, and what the verdict is. Each home of TAB2S03a, TAB2S03b and TAB2S04c is told them and may not change them.

## Read

- autobuild/steps/TAB2-common.md, autobuild/steps/TAB2-figures.md (the specification)
- packages/experiments/src/types.ts; packages/experiment-rules/src/contract.ts and src/constants.ts; packages/experiment-rules/test/cases (one case file, for the look of worked numbers)
- packages/server-admin/test/experiments/stories/{home,tell}.ts and memory-home.ts (TAB1's way to tell stories to several homes; follow it, do not edit it); packages/server/test/experiments/stand-in-kinds.ts

## Owns

- packages/server-admin/test/experiments/figure-stories/{home,units,totals,verdicts,tell}.ts, packages/server-admin/test/experiments/figures-memory.ts, packages/server-admin/test/experiments/figure-stories.test.ts, packages/server/test/experiments/measured-kinds.ts (all new)
- `"@erp/experiment-rules": "workspace:*"` in the devDependencies of packages/server-admin/package.json, its line in `.dependency-cruiser.cjs` when `pnpm check:imports` asks for one, and pnpm-lock.yaml (`pnpm install`)

## Interfaces

```ts
// figure-stories/home.ts: what a home must be able to do; each home connects itself
export interface FiguresHome {
  name: 'memory' | 'platform' | 'tenant'; scope: Scope;
  /** A running test of the measured stand-in kind, with these goals, shares, units and later stages. */
  open(input: { goals: readonly Goal[]; stages: readonly Stage[]; units: readonly PlannedUnit[]; startedAt: string; intakeUntil: string; minDays: number; maxDays: number; delivery?: 'drawn' | 'outside';
    state?: 'running' | 'waits' | 'watching'; winner?: VersionKey; watchFrom?: string; dropped?: readonly { key: VersionKey; at: string }[] }): Promise<string>;
  /** What `measure` will answer for a unit and goal from now on; undefined: the unit is not named. */
  answers(testId: string, value: (goal: string, unit: string) => number | null | undefined): void;
  /** One slice of due units; answers how many units it settled. */
  measureOnce(testId: string, now: Date): Promise<number>;
  /** Two slices at once; and one whose process dies after its first write. */
  measureTwice(testId: string, now: Date): Promise<void>; killedMeasure(testId: string, now: Date): Promise<void>;
  totals(testId: string): Promise<readonly { goal: string; stage: number; version: VersionKey; source: string; n: number; sum: number; squares: number; hits: number }[]>;
  unit(testId: string, unit: string): Promise<{ goalsDone: number; dueAt: string | null } | null>;
  put?(testId: string, input: { source: string; seq: number; rows: readonly HandedRow[] }): Promise<void>;   // TAB2S04b
  report?(testId: string, now: Date): Promise<TestReportLike>;                                               // TAB2S04c
  /** Keeps verdict and split counts as a tick does; and the counts kept so far. */
  keep?(testId: string, now: Date): Promise<void>; kept?(testId: string): Promise<readonly { stage: number; units: number; counts: Partial<Record<VersionKey, number>> }[]>;   // TAB2S04c
  /** Drops a version, as TAB3 will, without touching a total; and ends the test. */
  drop?(testId: string, key: VersionKey, now: Date): Promise<void>; end?(testId: string, now: Date): Promise<void>;                                                             // TAB2S04c
}
export interface FigureStory { id: string; group: 'units' | 'handed' | 'verdict'; title: string; run(home: FiguresHome): Promise<void> }
```

`measured-kinds.ts` holds two stand-in kinds with `measure` (one per home; keys `standin.platform.measured`, `standin.tenant.measured`) whose answers a test sets, and `useMeasuredKinds()` with an undo, built like `useStandInKinds`. It also opens their gates for tests.

**Group `units`** (7): FS01 three goals at 24, 24 and 72 hours, read in order; FS02 an amount above `capMinor` and one above `uncutCapMinor`, both totals; FS03 null, asked again after 6 hours, then a value; FS04 null for 7 days: `<goal>:missing`, and the next goal is still read; FS05 two slices at once that asked for the same units, and a killed one: each unit once; FS06 a unit not counted, and a unit of a dropped version whose result still belongs to it; FS07 501 due units in two slices.
**Group `handed`** (3): FS08 two sources; an equal `seq` sets the rows again, a lower one changes nothing; FS09 an amount without its `:uncut` rows, a goal, stage or version the test does not have, the source `units`: refused as a whole; FS10 a source that sends fewer rows than before (they are set: what is missing now is gone).
**Group `verdict`** (7): FS11 a share, shares 50/50 then 80/20 over two stages: the lead by hand from the formula of design 5.2 (quoted in the story), `too_early` before `minDays`, `winner` after; FS12 an amount whose two leads differ: `leadsDiffer`; FS13 3 % missing: `too_early`, then `undecided` when complete; FS14 `watching` (required case): three versions, `c` in use, a stage from before `watch_from` in which `c` was far ahead and one since then in which it is worse, with a goal of measure `amount`, a guard goal and a split count in each stage: only the later stage counts in all four places, only `c` is judged, `days` count from `watch_from`, and `c` stands in `drop`; the same figures without `watching` say `winner`; FS15 a stage of 400 units with a broken split: `broken`, and the counts kept are those of the first 400 by `seen_at`, though the tick saw 430; FS16 a test stopped on day 5 with a proven leader and `minDays` 14: `too_early` on day 5, on day 20, and after its units are gone; **FS17 a drop** (required case): `b` and `c` run, the verdict kept says `drop` `b`; `b` is dropped and no total changes: the next `keep` keeps a new verdict in which `b` is judged no more, `c` is measured against the same bound as before (two challengers at the start), and when `c` is dropped too the state is `no_better`.

- Stories import only `@erp/db/id`, `@erp/experiments`, `vitest` and their own folder. Every number has its working in a comment: a reader checks it with a calculator.
- `figures-memory.ts` is a reference home in memory, the simplest thing that obeys the rules. For the verdict group it may call `@erp/experiment-rules`, but the expected numbers in the stories come from your own calculation, not from it. `figure-stories.test.ts` tells all 17 to it, and shows with at least six faulty copies of the home (a unit counted twice, one total cut wrong, missing in the totals, lower `seq` wins, stages before `watch_from`, a dropped version still judged, no new verdict after a drop, counts at the moment of the tick, an ended test that goes on counting days) which story finds each.

## Done when

- `node autobuild/steps/tab2-checks.mjs named 'memory FS01..17: |a faulty home' packages/server-admin/test/experiments/figure-stories.test.ts` passes, `pnpm install --frozen-lockfile` and `pnpm check:imports` exit 0; titles are `<home> FS<nn>: …`
- the three phases exit 0; the report has `Rule 14:`, `Settled details:`, `For later steps:` and `Rules unclear:` (each point where the rules file left two readings, and the one you took; or "none")

No full `pnpm verify` in this step: it adds tests only.

## For the reviewer

Can every story be told through `FiguresHome` alone, without a hidden switch? Work out FS02, FS11, FS12, FS14 and FS17 yourself before you read the comments. Then ask of each rule F1 to F15 which story fails when the code breaks it, and add a story for a rule none would catch. After this step the files are frozen.

## Out of scope

- Tables, product code, a home on the database.
