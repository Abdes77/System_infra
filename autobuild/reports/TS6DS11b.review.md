# TS6DS11b: review

Reviewed `git diff 1b66d88cb3 f06458c9e2` against the brief, then the step beside what the merge of main e7da8fba1
(commit 6024badd3a) brought to deletion and closing: `tenants.reopen`, the closed workspaces of billing, migration 5989,
trials and refunds. Three problems found and repaired, none of them in the step's own rules of deletion and restore, which
hold as built. Two came from the meeting with main, one is a sentence of the runbook.

The full verify is not run here: the coordinator runs it once on the tree I leave and adds its line. After my last change I
ran, on that tree:

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` (at the same time) | 0, 0, 0 | on the final tree |
| `pnpm test packages/server-admin/test/tenants/reopen.test.ts apps/admin/test/overview-refusals.test.tsx packages/i18n/test packages/server-admin/test/lifecycle/line.test.ts packages/server-admin/test/gate/gate.test.ts packages/server-admin/test/overrides/no-record-data.test.ts` | 0 | 6 files, 236 cases, none skipped |

Before my changes, on the merged tree as the builder left it:

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm test packages/server-admin/test/databases/move-exclusion.test.ts packages/server-admin/test/lifecycle/{delete,line,beside-move,refunds}.test.ts packages/server-admin/test/tenant-access packages/db/test/copy/runner.test.ts packages/server-admin/test/tenants/reopen.test.ts` | 0 | 8 files, 470 cases |
| `pnpm test packages/server-admin/test/restore` | 0 | 28 files, 265 cases |
| the same, without the step's changes to `restore/engine.ts`, `replay.ts`, `swap.ts` (for the timing below; put back, `git diff` of the folder empty) | 0 | 28 files, 265 cases |

`ps -ef | grep -c "[v]itest"`: 0 at the end. No server was started. Nothing was committed.

## Problems found and what changed

1. **A deletion that `tenants.reopen` ends while it waits past its `check` never got its cleanup** (low;
   `packages/server-admin/src/procedures/reopen.ts`, main's file of track TUI08, first met by this track in the last merge).
   The step makes "begun" mean "past the line": a deletion that waits `queued` in `retain`, `documents` or `objects` before
   its line has not begun, and the brief asks that one ended there keeps its `lease_until` (`pastCheckSql`), so that the tick
   runs its cleanup. `cancelOperation`, `lifecycle.setRetention` and the hourly part do. `endDeletions` of the reopening gave
   a lease to a `running` deletion only, so one that waited (for a move, or for refunds between two slices of `retain`) was
   ended without one, and a retained file it had half written stayed unfinished in the ops store for good. No data of a
   tenant is lost or shown by it. Changed: the same `case` as in `cancelOperation` (`when pastCheckSql then now()`), and the
   comment. Test: four cases in `packages/server-admin/test/tenants/reopen.test.ts` (waits in `check`: nothing owed; in
   `retain`, `documents`, `objects`: ended `not_closed` and cleaned by the next tick). Without the change the three fail.
2. **The staff page said "It is not certain what was deleted" for the new refusal `move_open`** (low;
   `apps/admin/src/views/tenants/overview.tsx`). `tenants.delete` now answers `CONFLICT` `move_open` while a move has not
   switched, before anything is made. The Overview tab shows every `CONFLICT` whose reason it does not know as
   `delete.unsure`, which sends staff to look for a half-done deletion that does not exist, and does not say what to do.
   Changed: `move_open` is in `NOT_DELETED`, with the text `admin.delete.refused.move_open` in
   `packages/i18n/locales/en.json` (`ar-XB.json` made again with `pnpm i18n:test-language`: one line). No new screen and no
   browser test. Test: one row in `apps/admin/test/overview-refusals.test.tsx`, in both languages; without the change it fails.
3. **The runbook promised more of `pnpm db:move run --watch` than it does** (low; `docs/RUNBOOK.md`, the sentence this step
   wrote). It said that the next run of `--watch` gives up the move of a closed tenant. The watch runs a move only from
   `--lead-hours` (24) before its window (`ranksOf` in `tools/db/move-watch.mjs`), so a `scheduled` move with a later window
   stays until then, and `tenants.delete` answers `move_open` meanwhile. Changed: the sentence names `run --id <move>` as what
   ends it at once and says when the watch does. Code unchanged: nothing waits for ever (an automatic deletion asks for the
   abort itself, and the watch runs an abort at once), and staff can cancel the move.

Also added: two lines at the end of `docs/DECISIONS.md` (problems 1 and 2) and two sentences in the step's own paragraph of
`docs/ARCHITECTURE.md`. The line of 30 December 2026 about the order of review and verify in `docs/DECISIONS.md` was in the
working tree before me and is not mine.

Frozen contract files changed by the step or by me: none.

## The 18 cases over 5 s: the step did not make them slower

- **The 17 of `packages/server-admin/test/restore`.** Measured on this machine, one run after the other: the folder with the
  step, then without its three restore source changes. The 17 cases took 164.4 s with the step and 164.9 s without it; every
  one of them is over 5 s without the step too (the longest, `after-restore.test.ts`: 23.3 s with, 23.6 s without). All 265
  cases of the folder: 485.6 s with, 475.7 s without, a difference of 2 %. The builder's run of the same code took 391.5 s
  for them, so one run differs from the next by far more than that. What the step adds to a real run is about ten small
  reads of the platform database (two in `requestRun`, one in the check phase, three before the swap and three in it).
- **`lifecycle/line.test.ts`, "such a write at every one of the five tries"** (10.4 s here twice, 10.3 s at the builder's):
  five tries of the closing in `objects`, each of which waits its 2 s for a held lock. The step changed `check`, which this
  case passes once, and the test has had its own limit of 60 s since it was written.
- Seen in passing, not the step's: on this machine 31 cases of the restore folder were over 5 s with the step and 26 without,
  the others being cases of 3.2 to 5 s at the builder's; and `overrides/no-record-data.test.ts` (main's) had one of 5,031 ms.

## What I checked, and found right

- **No path deletes a tenant while rows of it are left in another database.** `beginRemoval` asks `hasOpenMove` under the
  lock on the tenant's row, every later slice asks `moveWait`, and `openOperations` lets no move be scheduled or started beside
  a deletion or past its line. A move ends `done` only after the source is emptied, `aborted` only after the target is, and
  `failed` only from `scheduled`, where nothing was copied. `deleteTenant` removes the rows of `tenant_moves` after that.
- **A deletion cannot wait for ever without saying why.** In `check` it asks the move to end, in the order the brief gives
  (every no of `mayDelete`, `no_store`, `restore_open`, then the move, then export, refunds, Stripe); `mayDelete` is asked
  again under the lock, and a no there goes back through the first look, which ends it. Past `check` a move can only be met
  that the runner itself gives up (`tenant_closed`) or cleans after its seven days; each wait is `queued` with
  `waiting: 'move_open'`, beside `waitingFor: 'refunds'` when both hold.
- **"Begun" opens nothing past the line.** `deletionBegunSql` is `removalBegunSql`; every user of it adds `state = 'queued'`.
  `keyLostSql` is the old condition written out, character for character in its meaning. `tenants.reopen` of main uses a
  wider condition of its own and refuses from the first removal on; it ends a deletion that waits before the line, which is
  what the step wants (see problem 1 for the lease).
- **Every transaction takes the tenant's row first.** `deletionToRun` (`closingToDelete`), the look in `check`
  (`withoutRestoreRun`), `requestRun` (`lockTenant`), `scheduleTenantMove` (its own `for no key update`, and both callers,
  `moves.schedule` and `tools/db/move.mjs`, call it in a transaction that locked the tenant and then the databases).
  `endOpenMove` writes rows of `tenant_moves` under that lock, in the order of the switch of a move. `giveUpIfClosed` is one
  statement that locks the move's row only.
- **No restore path goes around `moved_since`.** One function makes a run (`requestRun`) and one makes the swap
  (`swappingPhase`, also for `needs_command`); `prepare` and the swap's transaction both ask. A refusal thrown by `prepare`
  when the swap had committed before a stop is caught like any other and the run goes on from its entry (F12-4). A point
  between the time a switch is stamped and its commit is covered by the second rule (the snapshot's `database_id`).
- **Beside main.** The runner of a move gives up a move of a tenant the billing sweep closed, as of one staff closed (both
  store `status`); a card-less trial that is over but not stored yet is not closed for it, and is within the hour.
  `tenants.reopen` beside a waiting deletion and its move: the deletion ends, the move stays aborted or cleaned, as the brief
  says. Migration 5989 reads only. The refund wait keeps its meaning (`refunds.test.ts`, both waits).
- **Tests.** The two answers of `beside-move.test.ts` and the split of `logged.test.ts` are what the brief names; no other
  assertion was loosened. The new cases use the real runner of a move, the real restore engine and the real deletion.
- **Rule 7.** Nothing was copied from elsewhere, by the step or by me; no new dependency.

## Left as built, for whoever plans the next steps

- A switched move counts as open for a restore for its seven days (the builder's decision, in `docs/DECISIONS.md`, and the
  brief's wording). So no preview and no restore of a workspace can start in the week after it was moved, and no command
  shortens that week. It is safe; whether a restore may start once the switch is finished and settled is a decision for the
  plan, not a repair.
- `pnpm db:move run --watch` does not look at a `scheduled` move of a closed tenant before its lead time (problem 3). It
  could give such a move up at once; that is a change of `tools/db/move-watch.mjs`, outside this step.

## The full verify, run by the coordinator

Verify: exit 0

Verify time: 7813 s

In parts, once on the reviewed code (the review of this step ran first, `docs/DECISIONS.md`, line "TS6D, 30 December 2026"), commit
2ad60f6efd, 30 December 05:18 to 07:31 UTC:

- typecheck exit 0 1 s
- lint exit 0 37 s
- check exit 0 140 s
- shard1 exit 1 893 s Test Files 2 failed | 432 passed | 6 skipped (440) Tests 7 failed | 17463 passed | 9 skipped (17479)
- shard2 exit 0 920 s Test Files 437 passed | 4 skipped (441) Tests 19199 passed | 6 skipped (19205)
- shard3 exit 0 896 s Test Files 437 passed | 4 skipped (441) Tests 17777 passed | 9 skipped (17786)
- shard4 exit 0 884 s Test Files 436 passed | 6 skipped (442) Tests 19672 passed | 9 skipped (19681)
- shard5 exit 0 1376 s Test Files 436 passed | 6 skipped (442) Tests 19997 passed | 25 skipped (20022)
- shard6 exit 0 713 s Test Files 435 passed | 6 skipped (441) Tests 17168 passed | 12 skipped (17180)
- shard7 exit 0 704 s Test Files 438 passed | 4 skipped (442) Tests 16734 passed | 14 skipped (16748)
- shard8 exit 0 718 s Test Files 437 passed | 5 skipped (442) Tests 25262 passed | 5 skipped (25267)
- again-shard1 exit 0 709 s Test Files 434 passed | 6 skipped (440) Tests 17470 passed | 9 skipped (17479)

Shard 1, first run, red on two files of main that hold no code of this step; one repeat on the same tree, as the brief allows, is green:
`packages/server/test/isolation/limits.test.ts`, "T06C attack 6" (the number 2783 of tenant B stood by chance in the request id
01a2c56e-2783-...; known, `autobuild/FINDINGS.md` line 155; six later cases of the file follow from it) and
`apps/client/test/shared-list.test.tsx`, "asks once at a visit" (4 calls, 3 expected; TS6D-F3).
