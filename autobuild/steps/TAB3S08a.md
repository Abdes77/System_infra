# TAB3S08a · Putting a version into use and taking it back: the platform's home

## Outcome

`packages/server-admin/src/experiments/apply.ts` puts a version of a platform thing into use and takes it back, in one transaction with its record, with the state of the test and with the kind's own change. Killed at any point, or called by two at once, it is done once or not at all. Only staff can do it while the mode is *show staff first*. No way out of `watching` leaves a winner in use that was not taken back or finished, also not a stop by staff.

## Read

- autobuild/steps/TAB3-common.md
- packages/server-admin/test/experiments/guard/{home,apply,tell}.ts (frozen; the group `apply` is the specification) and platform-guard-home.ts
- packages/server-admin/src/experiments/{store,policy,index}.ts (`hasApply` in store.ts answers false until this step; `record` and `PROCEDURES` there); packages/server/src/experiments/{moves,gates,locks,by,policy,kinds,errors}.ts; packages/experiments/src/state.ts; packages/experiment-rules/src/policy.ts (`applyRefusal`)
- packages/db/migrations/platform/4320_experiment_policy.sql; packages/db/test/experiment-policy-tables.test.ts (`BAD_APPLIES`, `GOOD_APPLIES`, the lists of indexes and checks); packages/server-admin/src/credits/audit.ts (`AUTO_AUDIT`), src/audit.ts

## Owns

- packages/server-admin/src/experiments/{apply,verdict}.ts (new), `hasApply` and the stop from `watching` in store.ts, index lines; in moves.ts `applyMove`, `returnMove`, `finishMove`, `waitMove`, `declineMove`; packages/server/src/experiments/apply-fns.ts (new: `ApplyFns` and the registry both homes use)
- a new migration of the platform (the next free number from 4325 on) with the two checks and two indexes under "The table"; packages/db/src/schema/platform.ts and packages/db/test/experiment-policy-tables.test.ts, which follow it as strictly as they are
- packages/server-admin/test/experiments/{apply.test.ts,apply-kinds.ts} (new: stand-in things in use, a table of the test's own); `apply` in platform-guard-home.ts, the group `apply` in platform-guard.test.ts

## Interfaces (design 7.3 and 7.4)

```ts
export interface ApplyFns<Tx> {
  apply(tx: Tx, input: { subject: string; version: TestVersion; testId: string | null }): Promise<{ before: Json; after: Json }>;
  undo(tx: Tx, input: { subject: string; before: Json; after: Json }): Promise<'done' | 'changed_since'>;
  finish?(tx: Tx, input: { subject: string; before: Json; after: Json }): Promise<void>;
}
export function registerPlatformApply(kind: string, fns: ApplyFns<SqlRunner>): void;
export function applyVersion(tx: SqlRunner, input: { kind: string; subject: string; testId: string | null; version: VersionKey | TestVersion; reason: string; rev?: number }, by: By, now?: Date): Promise<{ applyId: string }>;
export function undoApply(tx: SqlRunner, applyId: string, reason: string, by: By, now?: Date, rev?: number): Promise<'done' | 'changed_since'>;
/** verdict.ts: the newest whole `Verdict` of an open test, read by the server. */
export function verdictOfTest(conn: SqlRunner, testId: string): Promise<Verdict | null>;
export function endApplied(tx: SqlRunner, testId: string, by: By, now?: Date, rev?: number): Promise<void>;   // the 14 days are over: `finish`, then `ended` as `applied`
/** running → waits with its winner; waits → ended as `declined`. The watch and `decide` call them. */
export function waitForStaff(tx: SqlRunner, testId: string, winner: VersionKey, by: By, now?: Date, rev?: number): Promise<void>;
export function declineWinner(tx: SqlRunner, testId: string, by: By, now?: Date, rev?: number): Promise<void>;
```

- **The table.** The independent review of TAB3S02a found two kinds of wrong rows that 4320 lets in: an apply without a test by another origin than staff, and an apply of a test whose version is no challenger. The migration adds `check (test_id is not null or by = 'staff')` and `check (test_id is null or version in ('b', 'c', 'd'))`; an index on `(undo_refused_at) where undone_at is null and undo_refused_at is not null` (the alert of TAB3S10b) and one on `(at desc, id desc)` (the list of TAB3S10a). No `not valid`: when a local test database still holds such a row, delete the row there. The tables test stores a version of 200 characters with a test's id and rows of the AI without a test today: those rows change, the case for each length stays, and each new check gets its wrong row.

- **Locks and connections**: TAB3-common.md, "One lock order" and "Connections". Today `stopPlatformTest` takes the test's row alone; from here on it takes `lockSubject` first. Everything inside, the verdict and the facts too, is read through `tx`. Apply, undo, `endApplied` and **every stop of an open test, in whatever state**, read kind and subject without a lock, then take `lockSubject`, then the test's row. The inner function that undoes takes no lock itself; it is called with 1 and 2 held.
- **`applyVersion`**, in this order: `lockSubject`; **without a test, `in_test` while a test of this subject is open** (its `a` would no longer be what is in use); the test's row `for update`; an apply of this test that stands already with this version answers its id and changes nothing (another version: `wrong_state`); a `rev` that was given and is not the row's: `changed_since` (story GS35: the second of two staff); `policyIn(tx, kind, 'share')` and `applyRefusal` (a code of it refuses), which binds a kind that watches itself too; the state by `nextState(state, 'apply')`; the version is a challenger not dropped (`version_dropped`, **for staff too**: `applyRefusal` does not know which versions were dropped, answers null to staff always, and asks a kind with a `share` or `rate` goal for no verdict that names this version); **the version is checked again**: facts read now, act `use`, the test's `waived` codes; without a test `'skip'`, because staff act themselves. Then `apply` of the kind, the row in `experiment_applies`, and `applyMove`: state `watching`, winner, a stage with 9,000 for it and 1,000 for `a` (every other challenger 0 and dropped, `dropCode` `shares`, as `sharesMove` does; not made by it, because it gives a dropped part to `a` alone and passes the gate), `watch_from` = now, `watched_until` = now + 60 minutes, `return_wanted` null, `rev` + 1, event `applied`.
  Mode and list are read in this transaction and nowhere else. **No caller says what the figures are**: `applyRefusal` gets the verdict from `verdictOfTest`, read now, so neither an AI nor a kind can bring one of its own. A kind without `registerPlatformApply` refuses `no_apply`.
- **The verdict** comes from track TAB2. When `packages/server-admin/src/experiments/report.ts` is in the tree, `verdictOfTest` takes it from `reportOf`, asked over the connection it was given (design 7.4 writes `reportOf(testId)` without one: then TAB2's function gets the argument, for it is asked inside the transaction of the apply): `{ state: report.verdict, winner: report.winner, drop: report.drop, leads: report.leads, leadsDiffer: report.leadsDiffer }` (`report.state` is the test's state; the event `verdict` has no leads, so never from there). When it is not, it answers null, so nobody but staff applies anything, except a kind that watches itself with a `share` or `rate` goal, and one comment marks the line that TAB2 or this track's closing connects. `setVerdictsForTests(reader)` replaces it in the process of a software test only (as TAB1's `inSoftwareTest` decides), is not exported by index.ts, and is the one way in which stories, tests and KPI harnesses hand over a verdict.
- **`undoApply`**: the same locks; an apply undone already answers `done` and changes nothing; by the origin `watch` an apply whose test is not open any more is left alone (`wrong_state`): it was finished or decided meanwhile; an apply that is not the open test's own is refused `in_test` while a test of the subject is open. `undo` of the kind; `done`: `undone_at`, `undone_by`, `undo_reason`, `undo_code` (the code of a touch or of the watch; `staff` for staff, whose words go into `undo_reason`), and when the test is still open `returnMove`: `ended`, outcome `returned`, `outcome_code`, event `returned`. `changed_since`: only `undo_refused_at` = now and `undo_code` = `changed_since` are written, nothing in use and no state changes; the caller decides what follows (the watch ends the test, TAB3S09a). It works without a test. A kind whose `undo` changes something and then answers `changed_since` is stopped by a savepoint around the call. That works because no statement failed; an `undo` in which one failed throws, and the whole transaction is lost with it (the driver commits none that had a failed statement).
- **A stop while `watching`** (`stopPlatformTest(tx, testId, why, by, now, rev)`), by its outcome; the `rev`, when given, is compared before anything is undone:
  - `applied`, with an apply that stands: this is `endApplied`: `finish`, **no undo**. Without one: `no_apply`.
  - every other outcome: the standing apply is undone first, in the same transaction, by the same inner function. The test then ends with the outcome and code that were asked for: `stopped` from the procedure `experiments.stop` and from closing, `returned` (or another) from a kind that watches itself (design 7.4, 10.1 P4).
  - `changed_since` in that undo: what somebody put there stays. From staff, closing and the watch the test ends as `stopped`, `undo_blocked`, and the refusal is marked. From origin `kind` the outcome asked for stays and the apply is marked as undone by `kind`: such a kind may have put the old version back itself just before.
  An `undo` that throws refuses the stop, and the test goes on being watched. The watch ends a blocked return in the same way (TAB3S09a). `store.ts` and `apply.ts` must not import each other in a circle.
- **`endApplied`**: only from `watching` with an apply that stands; `finish` in the same transaction; repeated it changes nothing. Until then `a` can still act, so `finish` is called nowhere else.
- `hasApply(tx, testId)` answers whether a row stands, so `stopPlatformTest` with the outcome `applied` works only then. `waitMove` (running → waits, winner, event `waits`) and `declineMove` (waits → ended, `declined`) are only made here; TAB3S09a and S10a call `waitForStaff` and `declineWinner`; a `keep` on a running test is the stop with the outcome `declined`.
- Staff's applies and undos are audited by the procedure; those of `ai`, `kind` and `watch` leave a row in `platform.staff_audit` without a staff id and with `source: 'auto'`, through `record` of store.ts, which does it for `ai` and `watch` today (its other events by a kind stay without one). Reasons and codes only, never content.

- From TAB3S07 (autobuild/reports/TAB3S07.md, findings and "Plan changes needed"): new shares that take the watched winner to 0 are refused in both homes while it is in use (`setPlatformShares`, `setTenantShares`; finding 9); a stop, an undo or a return is the way. A case in each home.

## Done when

- `needs TAB3S08a` passes; `told platform apply …/platform-guard.test.ts` passes (9 stories), and the groups before it still do
- the migration ran for the three targets, `pnpm check:migrations` and `pnpm test packages/db` pass
- `apply.test.ts` also has what TAB3S05 could not test, because no apply existed: a `never` touch at the same moment as an apply, in both orders and with two real sessions (the version is refused with `version_dropped`, or it is in use and a return is wanted; never in use without one), and the same for `recheck` with a new list.
- `apply.test.ts` has: a version dropped by a touch, applied by staff, by a kind with a `share` goal and by the AI (`version_dropped`); a `rev` that is old for an apply, a wait, a decline, an end and a stop; two applies at once of one test, of two tests of one subject, and an apply at once with an undo, a stop, a touch, a new stage and a change of the mode, in both orders; a kill after each write (the statement after it fails) with nothing left and the repeat working; a kind whose `apply` throws; an undo twice; an undo after staff changed the thing; `finish` called once with two calls at once; a list saved between verdict and apply that the winner breaks; an apply without a test by staff and by each other origin; **each origin without a verdict, with one that names another version, that drops this one and with leads that differ, for a goal of measure `amount` and `share`**; **a stop with `applied` (finish once, winner stays in use), with `returned` by a kind, before and after that kind put the old version back itself, and by staff**; a stop, a decide, an undo, an apply, a touch and a tick of one test all at once, 200 rounds with kinds whose `facts` read the platform: no deadlock and no hang; a stop of a watched test with a return wanted, with something else in use, with an `undo` that throws, and at once with a tick; an apply without a test and an undo of an older apply while another test of the subject is open, after it ended, and at once with its start; a verdict seam that does nothing outside a software test
- `pnpm test packages/server/test/experiments packages/server-admin/test/experiments` passes; the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:` (what TAB3S08b reuses)

## Out of scope

- The tenant's home (TAB3S08b), the tick (TAB3S09a), procedures (TAB3S10a), any real kind (TAB5, TAB6). No review follows: TAB3S14 reviews it.
