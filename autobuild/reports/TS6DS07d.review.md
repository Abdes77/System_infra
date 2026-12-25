# TS6DS07d · Abort and cleaning: review

No changes needed.

Reviewed: `git diff 474b4c903721e8750f0f1654d4f07aadc9721b84 e72b3bef93485d66ed3eb3d12205168c56335333`, with
`packages/db/src/copy/{clean,move,window,rows,purge,hosting,turn,open,preflight}.ts` read around it, design 2.21 and
5.4 case 6, and the state table of `autobuild/steps/TS6DS07b.md`.

Run by me, on the tree as committed: `pnpm test packages/db/test/copy/clean.test.ts`, twice, exit 0, 53 of 53; slowest
case 2.8 s. No full verify, as the brief says for a reviewer who changed nothing. `ps -ef | grep -c "[v]itest"` prints 0.

## What was traced

**Abort: which database, in which order.**

1. `requestAbort` (platform): one update, only in a state before `switching`; `scheduled` becomes `aborted` in it.
   The update and the one that stores `switching` (`and not cursor ? 'abort_requested'`) are on the same row, so one
   of them loses: an abort is never stored beside a switch. From `switching` on: `MoveStateError` with the state.
2. `openSource` (`from_database_id`): the row is read under the tenant's lock when the move is in its window, so a
   `setHosting` on its way from a runner that lost its place has landed first. `read_only`/`verifying`: `giveUp` of
   TS6DS07b (source `active` committed, then state `ready`). The source is open before anything is deleted, and a
   target that is away does not prevent it. A pair of hosting rows the table does not have: `not_hosted`, nothing changed.
3. `emptyTarget` (`to_database_id`): own lanes closed, `erp:copy:<move>` of the target taken alone, hosting row read
   after that, `emptyTenant(to_database_id, 'incoming')`, row put back to `stats.targetHostingBefore`, lock released
   with its lane. Only then `aborted`.
4. A kill between any two parts leaves `abort_requested` in the cursor. `run` looks at it before the client-URL check
   and before `turnOf`, so no later run reaches `prepare` or a copy; it finds the target `incoming` (empties again,
   nothing left) or already put back (nothing deleted). The registry names the source throughout, the target is
   `incoming` until it is empty, and `emptyTenant` reads route and hosting row again in every batch (`lives_here`
   case). So the tenant is never served from an emptied copy, and the database the registry names is never emptied.

**No copier beside the purge.** Every writer to the target's tenant rows uses a lane of `openSides`, and each of
those joins `erp:copy:<move>` shared before its first statement; `onTarget` lanes only read, and put the row back
under the exclusive lock. The other connections to the target (`replayGenerated`, `withOwner` for the dated parts)
write no tenant row. A runner without the platform lock cannot commit on a new lane (`guarded` asks the platform
connection first), and a commit that was already on its way holds the shared lock until its backend ends. The case
with the hanging commit shows the order on the server, not in the client.

**Cleaning.** Only from `switched` with both marks and `cleanup_after` reached, or from `cleaning`. Target must be
`active`, then `emptyTenant(from_database_id, 'moved')`, then `done`; the `moved` row is not touched. A second move
of the tenant cannot exist before `done` (unique index, case "a move to b and back"), so `from_database_id` cannot
have become live again through a move; if the route or a hosting row differs for another reason, the batch refuses
(`lives_here`, `state_differs`, `not_hosted`: three cases, nothing deleted, state stays `cleaning`). `failed` is
never stored. The lock of the runner is checked before each table, and the beat ends the purge's signal within 10 s
of a lost platform connection.

**Runner at work.** `givenUp` is set at the look before each commit on the target and at each beat; the bulk copy
ends after the batch, rounds, pass and pause end with the signal's reason, and `run` takes the next turn as the
abort. The window does not listen to it and ends by `setState`, as decided.

**Tests.** Each "Done when" item has its case and asserts on rows, not on calls: `keeping` compares `tenantSums` of
the neighbour in both databases and of the live copy, and requires them to be non-empty; `backOnSource` writes
through the client role and counts the row in both databases. The two changed old cases (`window.test.ts`,
`switch.test.ts`) follow the new behaviour and loosen nothing. No frozen contract file is in the diff. Nothing was
copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## Notes, none a defect today

- **Low.** A stop with a `MoveSafetyError` or `not_hosted` is tried again by every later `runMove` of that move
  (harmless: each batch checks again). "Not by itself" is therefore the caller's rule: TS6DS08b's `--watch` must
  skip a `cleaning` move whose `error` is one of those codes, as its brief says.
- **Low.** With `wait: false`, a runner that sees the abort in the bulk copy ends its turn with `next: 'copy'`; the
  abort is done by the next run or by the command that waits for the lock. A caller must not read that `next` as
  "the copy goes on".
- **Low.** `givenUp` stays set for the life of a run. Nothing removes `abort_requested` from a cursor today; a step
  that adds "undo cancel" would have to end the runner, or its copy turns would end at once, again and again.
- **Low.** An `incoming` target without `stats.targetHostingBefore` gets its row removed. Not reachable: `prepare`
  stores the key before it sets `incoming`, and the preflight refuses a move that starts with the target `incoming`.
