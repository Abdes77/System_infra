# TS6DS08b: review

Reviewed `git diff d810e36d0cfde6f26e90ee3cc137548a9db05795 c860391c946af19fabbd3180e821c11cc6adba40` against the brief
and `docs/design/part-30.md` 2.17, 2.21 to 2.23. One fault repaired, three cases added, two decision lines added.

Verify: exit 0
Verify time: 2368 s

`Test Files 2394 passed | 34 skipped (2428)`, `Tests 97576 passed | 63 skipped (97639)`, one run, after the last change.
Before it: `pnpm test packages/db/test/copy tools/db/test/move.test.ts packages/db/test/write-path`: exit 0, 28 files,
729 cases; `pnpm typecheck`, `pnpm lint`, `pnpm check`: each exit 0. `ps -ef | grep -c "[v]itest"`: 0 afterwards.

## Problems found and what changed

1. **A move that staff gave up was not ended while a role's URL was missing** (medium; `tools/db/move.mjs`).
   `run --id` and every turn of `run --watch` asked for the URLs of the client and the admin before any work on a move
   that is `scheduled`, `copying` or `ready`, also when the row had `abort_requested`. An abort rebuilds no queue, so
   it needs neither; with one variable missing the watch printed the missing name every minute and never ended the
   move, and a deletion of the tenant waits for exactly that abort. Now `requireRoles` returns for a move that is given
   up (`aborting` of the watch's row, or `abort_requested` in the cursor of `loadMove`).
   Case: "and a move that staff gave up is ended without them, by a run and by the watch". Without the repair it fails
   (`expected 1 to be +0`); checked once by taking the repair out and putting it back.
2. **No case for a stop in the window** (low, test only; the brief: "in the window it finishes or gives up the window
   first and says so"). The behaviour was right. Case added: "a stop in the window gives it up, or ends the switch, and
   the command says which" (a stop before the check: `ready`, `stopped`, the tenant on the source, exit 0 and the line;
   a stop after `switching`: `switched`, both marks, exit 0 and the line).
3. **No case for the rounds of a `ready` move** (low, test only). The turn "a `ready` move whose window is within 15
   minutes" of the brief and the builder's own addition (rounds further ahead) had none, and neither had the rule
   that the watch comes back at the `at` of `runMove` outside a window that was given up. The behaviour was right.
   Case added: "keeps a ready move fresh by rounds, comes back when the engine says, and opens its window on time".
4. **A deviation without its decision line** (low). The report says the drain's 48 hours have no line in
   `docs/DECISIONS.md`; added, with the line for repair 1, at the end of the file.

Files changed by the review: `tools/db/move.mjs`, `tools/db/test/move.test.ts`, `docs/DECISIONS.md`. No frozen
contract file was changed by the step or by the review. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs
no row.

## Checked and found right

- `move-schedule.ts`: each code of the brief; the insert checks the tenant and its database again and leaves two calls
  at once to the unique index; the reschedule is one update with the move's own notice and clears `notice_sent_at`
  and `error`; all statements are fixed, with parameters, in the platform schema only. The preflight now reads the
  open operations from the same function, with the same statement as before.
- `verify.ts`: the ranges are a partition by the primary key (first, between, last), read inside one `readTenant`;
  the sums over all ranges equal the one statement (the added case compares them for 1, 5, 7, 25 and 100 rows a
  range); `rangeRows` is checked to be a whole number before it reaches a statement; the window's check does not use
  ranges. A stopped pass rejects with the signal's reason, so `passAt` stays.
- `move-watch.mjs`, by reading and by running: the order of the turns; one wait per move, ended by a new time or an
  abort; a window given up is not reopened before its `at`; the nine codes that are left to a person are the brief's
  plus the two of the decision; work that can be put off ends for a window within `nearMs` and for a move that is
  kept out and has no runner; a database that stays away holds the watch for `holdMs` plus the engine's last tries.
  No turn without progress repeats at once except where the engine itself answers "now".
- The command: strict options, a fixed sentence for each wrong line, every line through one scrubbing function, exit
  codes. Run once by hand through `pnpm db:move` on the local `test` target: `list --open`, a usage error, and
  `run --watch` ended by Ctrl-C to the whole process group (both lines, exit, nothing left running).
- Tests: each "Done when" case is there and asserts what it names; nothing was weakened; the two changes in
  `packages/db/test/copy/kit.ts` do not make a case easier. No case over 5 s: in the full verify the slowest of the
  two files took 4,004 ms ("keeps both windows ...", the builder's) and 3,873 ms (the rounds case added here).

## Left as it is, for whoever comes next

- **Two tenants scheduled to the same target at the same moment** (low, placement, not isolation). `target_full` and
  `target_not_empty` are counted before the insert, and the unique index decides only between two moves of one
  tenant. The runner does not count again. A drain schedules one after the other, so this needs two callers at once.
  For TS6DS11a: `moves.schedule` runs in a transaction and can lock the target's row of `platform.databases`
  (`for no key update`) before it calls `scheduleTenantMove`.
- **A hook that takes files to another region is not seen when a move is scheduled** (low, nothing registers one
  yet). `moveProblems` always asks with `handled: false`, so once such a hook exists the command and the staff API
  still refuse with `cross_region`. Whoever registers the first `crossRegion` hook also gives it to the schedule.
- **A new time given while the runner opens the window** (low; the builder's finding, not repaired here): the window
  opens at the old, announced time. A repair belongs in `setState` of the engine, with the window's time as a
  condition, and needs a code of its own in `run()`.
- **Plan changes needed**, in addition to the builder's list: TS6DS16 (runbook): a move that was given up is ended by
  `run` also when the URLs of the client and the admin are missing; every other early move still asks for them.
