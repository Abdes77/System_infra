# TAB3S08a · Putting a version into use and taking it back: the platform's home

## Outcome

`packages/server-admin/src/experiments/apply.ts` puts a version of a platform thing into use and takes it back, in one transaction with its record, with the state of the test and with the kind's own change. Killed at any point, or called by two at once, it is done once or not at all. Only staff can do it while the mode is *show staff first*. No way out of `watching` leaves a winner in use that was not taken back or finished, also not a stop by staff.

## Read

- autobuild/steps/TAB3-common.md
- packages/server-admin/test/experiments/guard/{home,apply,tell}.ts (frozen; the group `apply` is the specification) and platform-guard-home.ts
- packages/server-admin/src/experiments/{store,policy,index}.ts (`hasApply` in store.ts answers false until this step); packages/server/src/experiments/{moves,gates,policy,kinds,errors}.ts; packages/experiments/src/state.ts; packages/experiment-rules/src/policy.ts (`applyRefusal`)
- packages/db/migrations/platform/4320_experiment_policy.sql; packages/server-admin/src/credits/audit.ts (`AUTO_AUDIT`), src/audit.ts

## Owns

- packages/server-admin/src/experiments/{apply,verdict}.ts (new), `hasApply` and the stop from `watching` in store.ts, index lines; in moves.ts `applyMove`, `returnMove`, `finishMove`, `waitMove`, `declineMove`; packages/server/src/experiments/apply-fns.ts (new: `ApplyFns` and the registry both homes use)
- packages/server-admin/test/experiments/{apply.test.ts,apply-kinds.ts} (new: stand-in things in use, a table of the test's own); `apply` in platform-guard-home.ts, the group `apply` in platform-guard.test.ts

## Interfaces (design 7.3 and 7.4)

```ts
export interface ApplyFns<Tx> {
  apply(tx: Tx, input: { subject: string; version: TestVersion; testId: string | null }): Promise<{ before: Json; after: Json }>;
  undo(tx: Tx, input: { subject: string; before: Json; after: Json }): Promise<'done' | 'changed_since'>;
  finish?(tx: Tx, input: { subject: string; before: Json; after: Json }): Promise<void>;
}
export function registerPlatformApply(kind: string, fns: ApplyFns<SqlRunner>): void;
export function applyVersion(tx: SqlRunner, input: { kind: string; subject: string; testId: string | null; version: VersionKey | TestVersion; reason: string }, by: By, now?: Date): Promise<{ applyId: string }>;
export function undoApply(tx: SqlRunner, applyId: string, reason: string, by: By, now?: Date): Promise<'done' | 'changed_since'>;
/** verdict.ts: the newest whole `Verdict` of an open test, read by the server. */
export function verdictOfTest(testId: string): Promise<Verdict | null>;
export function endApplied(tx: SqlRunner, testId: string, by: By, now?: Date): Promise<void>;   // the 14 days are over: `finish`, then `ended` as `applied`
```

- **Locks**: TAB3-common.md, "One lock order". Apply, undo, `endApplied` and **every stop of an open test, in whatever state**, read kind and subject without a lock, then take `lockSubject`, then the test's row. The inner function that undoes takes no lock itself; it is called with 1 and 2 held.
- **`applyVersion`**, in this order: `lockSubject`; **without a test, `in_test` while a test of this subject is open** (its `a` would no longer be what is in use); the test's row `for update`; an apply of this test that stands already with this version answers its id and changes nothing (another version: `wrong_state`); `policyIn(tx, kind, 'share')` and `applyRefusal` (a code of it refuses), which binds a kind that watches itself too; the state by `nextState(state, 'apply')`; the version is a challenger not dropped (`version_dropped`); **the version is checked again**: facts read now, act `use`, the test's `waived` codes; without a test `'skip'`, because staff act themselves. Then `apply` of the kind, the row in `experiment_applies`, and `applyMove`: state `watching`, winner, a stage with 9,000 for it and 1,000 for `a` (every other challenger 0 and dropped, as TAB1's shares do), `watch_from` = now, `watched_until` = now + 60 minutes, `return_wanted` null, `rev` + 1, event `applied`.
  Mode and list are read in this transaction and nowhere else. **No caller says what the figures are**: `applyRefusal` gets the verdict from `verdictOfTest`, read now, so neither an AI nor a kind can bring one of its own. A kind without `registerPlatformApply` refuses `no_apply`.
- **The verdict** comes from track TAB2. When `packages/server-admin/src/experiments/report.ts` is in the tree, `verdictOfTest` takes it from `reportOf(testId)`: `{ state: report.verdict, winner: report.winner, drop: report.drop, leads: report.leads, leadsDiffer: report.leadsDiffer }` (`report.state` is the test's state; the event `verdict` has no leads, so never from there). When it is not, it answers null, so nobody but staff applies anything, except a kind that watches itself with a `share` or `rate` goal, and one comment marks the line that TAB2 or this track's closing connects. `setVerdictsForTests(reader)` replaces it in the process of a software test only (as TAB1's `inSoftwareTest` decides), is not exported by index.ts, and is the one way in which stories, tests and KPI harnesses hand over a verdict.
- **`undoApply`**: the same locks; an apply undone already answers `done` and changes nothing; an apply that is not the open test's own is refused `in_test` while a test of the subject is open. `undo` of the kind; `done`: `undone_at`, `undone_by`, `undo_reason`, `undo_code` (the code of a touch or of the watch; `staff` for staff, whose words go into `undo_reason`), and when the test is still open `returnMove`: `ended`, outcome `returned`, `outcome_code`, event `returned`. `changed_since`: only `undo_refused_at` = now and `undo_code` = `changed_since` are written, nothing in use and no state changes; the caller decides what follows (the watch ends the test, TAB3S09a). It works without a test. A kind whose `undo` changes something and then answers `changed_since` is stopped by a savepoint around the call.
- **A stop while `watching`** (`stopPlatformTest`), by its outcome:
  - `applied`, with an apply that stands: this is `endApplied`: `finish`, **no undo**. Without one: `no_apply`.
  - every other outcome: the standing apply is undone first, in the same transaction, by the same inner function. The test then ends with the outcome and code that were asked for: `stopped` from the procedure `experiments.stop` and from closing, `returned` (or another) from a kind that watches itself (design 7.4, 10.1 P4).
  - `changed_since` in that undo: what somebody put there stays. From staff, closing and the watch the test ends as `stopped`, `undo_blocked`, and the refusal is marked. From origin `kind` the outcome asked for stays and the apply is marked as undone by `kind`: such a kind may have put the old version back itself just before.
  An `undo` that throws refuses the stop, and the test goes on being watched. The watch ends a blocked return in the same way (TAB3S09a). `store.ts` and `apply.ts` must not import each other in a circle.
- **`endApplied`**: only from `watching` with an apply that stands; `finish` in the same transaction; repeated it changes nothing. Until then `a` can still act, so `finish` is called nowhere else.
- `hasApply(tx, testId)` answers whether a row stands, so `stopPlatformTest` with the outcome `applied` works only then. `waitMove` (running → waits, winner, event `waits`) and `declineMove` (waits → ended, `declined`) are only made here; TAB3S09a and S10a call them.
- Staff's applies and undos are audited by the procedure; those of `ai`, `kind` and `watch` leave a row in `platform.staff_audit` without a staff id and with `source: 'auto'`, as store.ts does. Reasons and codes only, never content.

## Done when

- `needs TAB3S08a` passes; `told platform apply …/platform-guard.test.ts` passes (9 stories), and the groups before it still do
- `apply.test.ts` has: two applies at once of one test, of two tests of one subject, and an apply at once with an undo, a stop, a touch, a new stage and a change of the mode, in both orders; a kill after each write (the statement after it fails) with nothing left and the repeat working; a kind whose `apply` throws; an undo twice; an undo after staff changed the thing; `finish` called once with two calls at once; a list saved between verdict and apply that the winner breaks; an apply without a test by staff and by each other origin; **each origin without a verdict, with one that names another version, that drops this one and with leads that differ, for a goal of measure `amount` and `share`**; **a stop with `applied` (finish once, winner stays in use), with `returned` by a kind, before and after that kind put the old version back itself, and by staff**; a stop, a decide, an undo, an apply, a touch and a tick of one test all at once, 200 rounds: no deadlock; a stop of a watched test with a return wanted, with something else in use, with an `undo` that throws, and at once with a tick; an apply without a test and an undo of an older apply while another test of the subject is open, after it ended, and at once with its start; a verdict seam that does nothing outside a software test
- `pnpm test packages/server/test/experiments packages/server-admin/test/experiments` passes; the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:` (what TAB3S08b reuses)

## Out of scope

- The tenant's home (TAB3S08b), the tick (TAB3S09a), procedures (TAB3S10a), any real kind (TAB5, TAB6). No review follows: TAB3S14 reviews it.
