# TAB3S09a · The watch of the platform's tests

## Outcome

Every 30 seconds the staff side looks at each open platform test that the engine watches, does what `nextMove` says, and only then confirms for another 60 minutes that somebody is watching. A wanted return is done first and does not depend on any figure. When the watch stops working, every unit gets the old version after 60 minutes by itself.

## Read

- autobuild/steps/TAB3-common.md; docs/design/part-43.md sections 5.6 and 7.6 only
- packages/server-admin/test/experiments/guard/{home,watch,tell}.ts (frozen; the group `watch` is the specification) and platform-guard-home.ts
- packages/experiment-rules/src/{contract,move}.ts (`MoveInput` and its comments: a row for `a` for every code; `dropped`, `off`, `offMs`, `applied`)
- packages/server-admin/src/experiments/{tick,walk,apply,verdict,store,policy}.ts and `steps/` (`kindsOf(ctx)` in walk.ts says which platform tests a step may look at; steps/recheck.ts is the pattern); packages/server/src/experiments/{moves,row,policy,touch}.ts; packages/server-admin/src/fleet/tick.ts lines 1 to 90 and fleet/budget.ts

## Owns

- packages/server/src/experiments/watch-input.ts (new, for both homes); packages/server-admin/src/experiments/watch.ts and steps/{returns,watch}.ts (new); one line each in `PLATFORM_TICK_STEPS`; in moves.ts and `PROCEDURES` the events `worse`, `off` and `on`; index lines
- packages/server-admin/test/experiments/watch.test.ts, packages/server/test/experiments/watch-input.test.ts (new); `watch` in platform-guard-home.ts, the group `watch` in platform-guard.test.ts

## Interfaces

```ts
// watch-input.ts, pure: everything nextMove wants, from rows that were read
export function moveInputOf(input: { test: TestRow; verdict: Verdict | null; mode: Mode; limits: StaffLimits; off: boolean; applied: { by: …; winner: VersionKey } | null;
  touches: readonly { version: VersionKey; code: string; refused: number }[]; units: Readonly<Partial<Record<VersionKey, number>>>;
  events: readonly { event: string; at: string }[]; limitsOfKind: readonly LimitSpec[]; now: Date }): MoveInput;
// watch.ts
export function watchPlatformTest(test: TestRow, now: Date): Promise<Move['do']>;
```

- **Steps** are `PlatformTickStep`s under the one lease of the part: `returns` stands before `closingStep`, `watch` between `recheckStep` and `purgeUnitsStep`, so the order is returns, closing, recheck, watch, purge-units, upkeep, mend-index. `mendIndexStep` of TAB1S11 stays last and `watch` far before it: once a day it reads every index row of every tenant, how many a tenant has is not limited, and it takes what is left of the budget. No return and no confirmation may wait for it. The list and the comment above it in tick.ts grow by the two names. They look only at the tests the seams `kinds` and `tenantIds` leave (TAB3S05), begin nothing under `FLEET_STOP_MARGIN_MS`, and answer `stopped: 'budget'` when work is left. A step that fails does not keep the next from running and tells it nothing: what went wrong for a test is read from its row (next points). A test whose kind this process does not know cannot be undone or checked: it is reported, not moved and not confirmed.
- **The verdict** is `verdictOfTest` of TAB3S08a. Until TAB2 is in the tree it answers null, so nothing is decided on figures. An `apply` reads it a second time inside `applyVersion`; when it changed in between, the refusal `no_winner` means the next tick looks again.
- **Step `returns`**, first in the list: every open test with `return_wanted`, watched by the engine: `undoApply` with that code and origin `watch`, without a `rev` (whatever else moved the test, it goes back). `changed_since` (somebody changed what is in use): nothing is undone and the test ends as `stopped` with the code `undo_blocked` (the inner function of TAB3S08a), else every tick would try again for ever and `a`, which may no longer be in use, would go on being given. **No story tells this** (the reference home leaves such a test `watching`): it needs its own cases, in a tick, with the test ended once, the apply marked and the next tick quiet. No figure, policy or list is read here.
- **Step `watch`**, after closing and `recheck`: for each open test with `watchedBy: 'engine'`, oldest confirmation first, one after another while the budget lasts: `nextMove(moveInputOf(…))`, then the move in one transaction of its own, **with the `rev` that was read for `moveInputOf`**: `drop` → `dropMove`; `wait_for_staff` → `waitForStaff`; `apply` → `applyVersion` by origin **`ai`**; `return` → `undoApply` as above, but with the `rev` (it was decided on figures); `end` as `applied` → `endApplied`, as anything else → the stop with that outcome; `warn` → an event `worse` with the code, only when the newest one does not say the same; `stay` → nothing. A move that hears `changed_since` or `wrong_state` lost to somebody else: the next tick looks again.
  **`watched_until` = now + 60 minutes is written last, only for tests of which returns, recheck and the watch worked in this tick** (as the row says it in that statement: open, `return_wanted` null, `limits_rev` that of the kind now, and looked at by this watch without an error), in one statement for all of them (rows in the order of their ids, `skip locked`), without a new `rev` and without an event (else staff's compare-and-set would fail every 30 seconds). A test whose watch throws is reported once, not confirmed, and holds up no other.
- **`moveInputOf`**: `since` is `started_at`, the newest event `waits`, or `watch_from`. `offMs` from events `off` and `on` that the watch itself writes when it sees the switch change (nobody keeps the history of a switch), so it is exact to one tick. `applied.by` from the standing apply; `kind` and `ai` as they are. **Refusals**: only codes of `most` limits of the kind (the code before `:` for a currency), summed since the day on which the state began; `acts` = units of that version noted since that same day, because acts are not counted; a row of `a` for every code. When no version has 3 refusals the list is empty and no unit is counted, so a tick does not read 50,000 rows for nothing. `returnCode` is `return_wanted`, which only a touch while `watching` sets (an undo by staff goes straight to `undoApply`), else null. `dropped` from the versions' `droppedAt`; `limitsComplete` from the policy, never from the test; `off` a strict boolean: `nextMove` stays for anything but `false`. Codes that begin `engine.` are not refusals.
- The whole watch of 200 open tests with nothing to do makes a fixed number of statements, not one per test (read tests, touches, applies and events for all at once). Events are read in the order `at, id`: those `experiment_touch` writes have random ids.
- **A list that stops the old version while the allowed winner is watched** (open finding 5 of TAB3S07) is decided in TAB3S09b, by a rule of the package that holds in both homes. Nothing of it belongs to this step: a list of the platform that stops `a` of an open test is refused when it is saved (`in_use_breaks`), and what is left (facts that changed since, or that hang on the act) needs no move of the watch. Do not end such a test here, and do not change `chooseVersion`.

- An `apply` that is refused with `changed_since` because somebody changed what is in use during the test (TAB3S08b): the test ends as `stopped` with the code `changed_since`; what is in use stays as it is. Otherwise every tick would try again, and `a`, which is no longer in use, would go on being given. A `changed_since` that comes from an old `rev` is the other case: nothing is written, the next tick looks again. Tell the two apart by looking, not by the text. A case for each.

## Done when

- `needs TAB3S09a` passes; `told platform watch …/platform-guard.test.ts` passes (4 stories), and the groups before it still do
- the gate runs the tests of `packages/experiment-rules`, KTB 6 and its planted faults in any case; a rule you need is added there (TAB3-common.md, "Rules"), never written into a file of this step
- `watch-input.test.ts`: each member with a case; a day border; a switch that went off and on twice and is off now; refusals of a `never` limit, of a missing fact and of an engine code left out
- `watch.test.ts` has: every answer of `nextMove` carried out; **ticks over a test that runs (a drop, a second drop, a winner, no winner) and over one that waits (left alone, declined after its days, its winner dropped)**, because no story tells them; a wanted return when something else is in use by now; a test that a touch moved after the watch read it (nothing is written, the next tick decides); a tick killed after each transaction and the next one; two ticks at once; a verdict older than a drop; a step before that threw (not confirmed); 61 minutes of silence and then a tick; the mode changed between verdict and apply; a budget that ends after 50 of 200 tests, the next tick goes on with the others; statements for 200 quiet tests counted; a test watched by its kind is never touched; `watched_until` changes no `rev`; an undo that is blocked ends the test once
- `pnpm test packages/server-admin/test/experiments packages/server-admin/test/fleet packages/server/test/experiments`, the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Verdicts:` (from TAB2's report, or none until it is merged), `Rule 14:`, `Settled details:`, `For later steps:`

## Out of scope

- Figures and verdicts (TAB2), the tenant's tick (TAB3S09b), alerts (TAB3S10b). No review follows: TAB3S14 reviews it.
