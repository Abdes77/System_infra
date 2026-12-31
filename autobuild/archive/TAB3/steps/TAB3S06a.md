# TAB3S06a · `armFor`: the one way to ask which version of a platform thing acts

## Outcome

`packages/server/src/experiments/arm.ts` answers, for one act, which version may do it. It reads test, switch and list, lets `chooseVersion` decide, asks for the draw and the facts only when the rules need them, notes the unit and reports a touch. Whatever goes wrong ends at the version in use, or for an act with money at nothing.

## Read

- autobuild/steps/TAB3-common.md
- packages/server-admin/test/experiments/guard/{home,arm,touch,tell}.ts (frozen; the groups `arm` and `touch` are the specification), platform-guard-home.ts
- packages/experiment-rules/src/{guard,contract,limits}.ts; packages/server/src/experiments/{units,unit-name,open,policy,touch,kinds,index}.ts; packages/db/migrations/platform/4304_experiments_repairs.sql from "As before (4303)"
- how a tenant's features are read in the server: `git grep -n "tenant_runtime" -- packages/server/src | head`; a promise that races a time: `packages/server/src/health/facts.ts` line 60 on, packages/server-admin/src/experiments/walk.ts (`answerOf`)

## Owns

- packages/server/src/experiments/{arm,guard-run}.ts (new) with their index lines; packages/server/test/experiments/arm.test.ts (new); the members `arm` in platform-guard-home.ts, the groups `arm,touch` in platform-guard.test.ts

## Interfaces (design 7.3)

```ts
export interface Arm { testId: string | null; version: VersionKey | 'none'; ref: string | null; content: Json; counts: VersionKey | null; why: GuardAnswer['why'] }
export function armFor(input: { kind: string; subject: string; unit: string | null; act: string; facts?: Json; tenantId?: string; userId?: string;
  before?: string;      // an older unit of the same person: its row is taken over; needs userId
  fresh?: boolean;      // true for every act with money
}): Promise<Arm>;
```

- **`guard-run.ts`**, used by both homes. `chooseVersion` is synchronous, but a draw and facts are not. So it is asked repeatedly: its `draw` and `check` answer from what was loaded, and throw a private marker for what is missing; the marker is caught, that one thing is loaded, and it is asked again (at most four rounds, because the function is pure). So nobody is drawn or noted unless the rules reach the draw, and no line of the guard is written here a second time. **`now` is read again in each round and once more before the answer leaves**: when what was read is older than 10 seconds by then, the rules are asked again with the new time and give `a`. `Pick` nothing yourself: `give`, `counts`, `why` and `touch` come from the answer.
- **What it is given.** `open` from the open test of the subject (`dropped` from the versions, `watchedUntil`, `limitsRev`); `readAt` the oldest of the reads; `off` and `limitsRev` from `policyOf`; the rules want a text and a number where the row may hold null, so `watchedUntil` null becomes `''` and the test's `limitsRev` null `-1`, which both pause; `draw`: `drawUnit({ test, unit, before, userId, now })` without `counts`, the **stored** version of its answer (`NotedUnit`), null when it answers null (intake over, or the test waits, and the unit has no row); `check(key)`: `checkFacts` over the kind's limits with the facts of that version, the caller's `facts` and the act, `'skip'` for the version in use (`a`, and the winner while `watching`), the test's `waived` for a challenger. `facts` that throws is `fact_missing`. Without an open test `a` is `kind.current(…)`; when there is none either, the answer is `none` without a touch.
- **A visitor who becomes a person.** The note of a unit is awaited before its version leaves `armFor`: nothing is noted behind the caller's back. So a visitor who was shown a version has a row when he signs in, and an ask for the person with `before` and `userId` takes it over (4304: also when the visitor was noted with this very person). The caller asks for the visitor first, awaits it, then for the person, and afterwards only with the person's unit. Notes running in this process are kept until they end (by test and unit), and an ask with `before` waits, within its 1.5 seconds, for the one of `before`.
  **What stays**: two processes that note the visitor and the person at the very same moment, or a note that ran past the time limit, leave two rows that both count, the person with a draw of its own, as if the person had come first. Nothing is done about it, and no migration: no limit is passed, no dropped version given, each unit keeps its one version, and the draw does not depend on it, so no side of the figures gains. Write it into the comment and the report; the judge of TAB3S11 must not call it a broken rule.
- `guard-run.ts` never imports `units.ts`: the import rule lets only `arm.ts` in, which hands the draw over. `before` without `userId` and a unit `checkUnit` refuses are the caller's mistake: a `TypeError` before anything is read.
- `takesPart` is false without a unit and, with `tenantId`, for a company without the feature `experiments.core`.
- **A touch** is reported before the answer, for the version the answer names, with the kind of refusal its own `check` gave. When `give` is `none` a touch of `a` with its code is reported too, when the first named another version: the alert `experiment_none_allowed` (TAB3S10b) reads the touches of `a`. A report that fails is itself reported (`throttledReport`) and changes nothing in the answer.
- **When something cannot be read**: without `fresh` the old value with its old `readAt` (the rules then give `a`); without any old value `a` of `current` is still held to the limits of the code; nothing readable at all: `none`. With `fresh` every failed read, a failed draw or `current` that throws is `none`. `none` from a failed read reports no touch.
- **An ask never hangs.** All loads of one ask together get 1.5 seconds; what is not there by then is a failed read (above), whether it was a list, a draw or facts. The repository has such a race more than once (see Read): use or share one, write no further. A draw that is stored after the time ran out does no harm: the next ask answers the stored version. While a read fails, callers share one attempt.
- **The switch is asked at every act, whatever the start did.** That TAB3S04 starts nothing while it is off replaces no check here: a test may have been started before, or at the same moment. `off` is that of `policyOf`, at most 10 seconds old, with `fresh` read now; while it is true nobody is drawn or noted and no challenger is given out.
- A kind that watches itself is not asked here (its own guard decides): `armFor` gives its version in use, uncounted, and that version still passes `checkFacts` with `'skip'`, else `none`. The clock is a seam for tests, not exported by index.ts.

## Done when

- `needs TAB3S06a` passes; `told platform arm,touch …/platform-guard.test.ts` passes (17 stories)
- `arm.test.ts` has: at most one draw and none in lines 1 to 4 of the guard; `check` asked at most twice and `facts` loaded once per version; a visitor who becomes a person, noted with and without the person's id, asked in the right order (one row counts, the same version) and both at once in one process (the person waits for the visitor's note); a note that ends after the time limit; the drop reported by another process seen after 10 seconds and at once with `fresh`; 9.9 and 10.1 seconds of age; facts that take 11 seconds, with a clock that runs on; a database that accepts and never answers: an answer within 2 seconds, with and without `fresh`; **an open test, then switched off for all and for its kind: at once with `fresh` and after at most 10 seconds without, `a`, no draw and no note, also for a unit that has a row; a watched winner too; while the switch cannot be read, no challenger** once the last reading is 10 seconds old (`all` is never committed: TAB3-common.md, "Test tools"; so `switchOff('all')` of platform-guard-home.ts, story GS21, goes through the seam); a kind that watches itself whose version in use breaks a limit; `experiment_unit_note` that throws, with and without `fresh`; the content of the answer is the stored version's; an act the kind does not have; 100 asks at once for one unit
- the statements of an ask are counted: no test open and warm caches 0 besides the kind's own reads; a known unit 1
- `pnpm check:imports` (the rule `experiment-units-only-guard` lets arm.ts in and nobody else), `pnpm test packages/server/test/experiments packages/server-admin/test/experiments`, the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:` (what TAB3S06b reuses of guard-run.ts)

## Out of scope

- A tenant's own things and pages near the visitor (TAB3S06b); signup and billing (TAB5). No review follows: TAB3S07 reviews it.
