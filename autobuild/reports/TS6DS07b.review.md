# TS6DS07b · review

Verify: exit 0
Verify time: 1623 s

(One full `pnpm verify` after the last change: typecheck, lint and check ok; `Test Files 1824 passed | 27 skipped`,
`Tests 73013 passed | 50 skipped`. It contains `pnpm test packages/db/test/copy packages/db/test/hosting`.
`ps -ef | grep -c "[v]itest"` prints 0; no scratch database is left.)

## Found and changed

1. **A window given up for more than one refusal stored `unexpected`** (low to medium: nothing unsafe, but the
   operator lost the reason). A run that finds the tenant read-only repeats the checks and gives up with
   `new WindowError(codesOf(refusals), refusals)`. `reasonOf` in `packages/db/src/copy/window.ts` passed that code
   through `codeOf`, which takes one word only, so `database_state, target_not_served` became `unexpected` in the
   row's `error` and in `db.move_window_failed`, while the same refusals before a window (`later`) are stored by
   name. Changed: `reasonOf` takes the code of a `WindowError` as it is (every such code is a constant, a checked
   hook code, or a list of those). Test, seen red first (`"error": "unexpected"`):
   `packages/db/test/copy/window.test.ts`, "found read-only while two checks refuse: given up, and the move names
   both".

No frozen contract file was changed (by the step or by this review). Nothing was copied from elsewhere; no new
screen.

## Checked and found right

Read first: `session.ts`, `hosting.ts`, then `window.ts`, `switch.ts`, `hooks.ts`, `turn.ts`, `move.ts`, `rows.ts`,
`open.ts`, `preflight.ts` (`HOSTED`), migrations tenant `3001`, platform `3002`, `routedTransaction`, design 2.4,
2.21, 5.4, 10.1.

- **Lock protocol against `hosting.enter`.** Every hosting state is set by `setHosting` (exclusive
  `erp:hosting:<tenant>` first). Order of locks is `erp:move`, `erp:online:meta` (shared, try), `erp:tenant-tools`
  (inside `setState` into `read_only`), `erp:hosting`; the settled read of `goOn` ends its transaction before the
  online lock is asked for. Each commit on the target and each change of the source's row looks at the runner's
  platform session first (`guarded`, `onSource`).
- **A runner that lost its lock.** The one gap of that look, a commit already on its way, is closed for the source
  by `readSettledHosting`, and for the target's row by the exclusive lock itself (the next `setHosting` there waits
  for it). A copy batch on its way holds its row locks, so nothing written after it can be overwritten by it.
- **Order of the switch** is that of design 2.21. `giveUp` without `targetToo` is only reached while the target is
  `incoming` (states `read_only`, `verifying`, or `switching` with the source already `active`); every give-up from
  `switching` with the source `read_only` shuts the target first. Part 4 is one transaction; only the trigger's
  two refusals lead back; anything else ends that connection and the stored state decides.
- **The table, row by row**: `goOn` with `fitsHosting`; any other pair answers `not_hosted` and changes nothing.
- **Exits that could leave the tenant read-only.** `not_hosted` and `route_differs` (both by the brief: a person
  has to look), a stopped run after five tries, and a run whose platform or target stays away; all leave the row as
  it is for the next run. No exit leaves two databases `active`.
- **Stale route, report on a copy**: reads of the source between part 4 and part 5 are the design's; after part 5
  `TENANT_MOVED` and the retry. The target's copy is asked before the flip only; `moved` from an earlier stay
  counts as seen, which refuses as well.
- **Tests are honest.** Three faults put in again on the present source, each red: no look at the lock in
  `onSource` (4 cases), the unsettled read in `goOn` (1), no shutting of the target when giving up (3). Slowest case
  2.6 s. Probed and green, then removed: a stopped run that finds the tenant read-only gives up (`stopped`); the
  platform connection cut before `state read_only`, `source read_only`, `epoch`, `route`, `source moved`, `queue`,
  `mark queueRebuilt` with a new one possible (the same run ends `switched`); a sign of life every millisecond.
- **Killed between each pair of switch parts**: `switch.test.ts`, "a run killed in the switch > before "<point>"",
  one case for each of `sequences`, `epoch`, `target active`, `route`, `source moved`, `mark sourceMoved`, `queue`,
  `mark queueRebuilt`, `hooks afterSwitch`; the commit of part 4 itself: "the connection to the platform is cut at
  the commit of the switch" (before, after).

## For later steps (not changed here)

- TS6DS08b: after a give-up the move is `ready` with its window still due, so the next run makes the tenant
  read-only again, each minute for up to an hour. Design 2.21 says of a failed verification "staff decide": the
  watch should not reopen a window whose `error` is `verify_failed` (the builder's report has the general case).
- TS6DS07e, TS6DS08b: a run without `signal` does not end while it is in `switching` and the target or the
  platform stays away, nor while giving up fails. Every caller should pass one.
- TS6DS11c: `route_differs` and `not_hosted` in `read_only`, `verifying` or `switching` keep the tenant read-only
  until a person acts; both need an alert.
