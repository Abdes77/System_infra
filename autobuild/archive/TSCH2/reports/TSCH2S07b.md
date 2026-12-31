STATUS: DONE

The repair, its tests and the documents are the work of attempt 1, kept as they were. Attempt 2 changed the one allowed line of `packages/db/test/schedule-tables.test.ts`, added the lines in `docs/DECISIONS.md` and `autobuild/FINDINGS.md`, and ran the checks again.

## Done when

1. **One full `pnpm verify` with exit 0 after the last code change**, in the background, nothing beside it:

Verify: exit 0 in 1371 s

   Test files: 1512 passed, 28 skipped (1540). Tests: 57865 passed, 50 skipped (57915). After it only this report and one timing line in `autobuild/FINDINGS.md` were written. `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, run on their own before it: exit 0 each.
2. **`pnpm test packages/server-admin/test/restore packages/db/test/tenant-tables.test.ts packages/server/test/schedule`: passes.** I ran it with `packages/db/test/schedule-tables.test.ts` added: 33 files, 470 tests passed. The three `TSCH2S07b` cases of `swap.test.ts` passed in the full run too.
3. **`pnpm check:db-access`: passes** (`db-access ok: 3656 files outside packages/db`).
4. **The swap file's time**, measured in attempt 1 (vitest JSON reporter, the file run alone; the file has not changed since):

Swap file time: before 21.2 s, after 29.5 s

   Growth 8.3 s. Inside the full run of this attempt, beside other test files, it took 46.0 s; there is no "before" for that number.
5. **The protected test file:** `git diff 1b0a7d3c33b126f978ee2d897e342b1ee9865d93 --numstat` gives `1 1`: line 375 now names `lockBeforeSwap: true`, nothing else changed.

## What was built

- `packages/db/src/tenant-tables.ts`: the optional member `lockBeforeSwap?: true`, set on `schedule_settings` only.
- `packages/server-admin/src/restore/swap.ts`: the swap's own transaction locks, `for update`, the tenant's rows of every marked table, after the applied-row check and the `records_copying` refusal and before `RESTORE_SWAP_SQL`. Names come from `ctx.manifest`, existence and quoting from the catalog; a table that does not exist live is skipped.
- `packages/server/src/schedule/holds.ts`: a comment on a `writeHold` that waited for the swap.
- `swap.test.ts`, `swap-support.ts`: one tenant (S), one dry run, three real runs, the real `writeHold`:
  1. the swap is seen waiting in `pg_locks` for the writer, with no tenant table written yet; afterwards the schedule equals the snapshot's;
  2. a booking begun in a replay hook waits, then throws `schedule_not_bound`; a retry is refused `schedule_slot_taken` by the restored hold;
  3. a marked table that does not exist live is skipped.
- `docs/HOWTO.md`, `docs/DECISIONS.md`, `autobuild/FINDINGS.md`: the lines the brief names.

**Without the repair** case 1 fails: two rows in `schedule_holds` where the snapshot has one. This was tried in attempt 1 and not repeated in attempt 2. Cases 2 and 3 then failed only because the failed case left its run open (`run_open`), so the trial says nothing about them.

Rule 14 search: none, platform-specific code. Reused: `writeHold`, `commitChange`, `registerRestoreReplay`, `pollUntil`, `realRun`, `stepUntil`.

Deviations: none in the code. The swapping step answers `finishing`, not `auth`, because the auth phase runs in the same step; the cases expect that, as the file's older cases do.

Skipped: none.

For the chain session (also in `autobuild/FINDINGS.md`; both read in the code, not reproduced, not repaired here):

- `TSCH2-07b-2`: `bookSlot` commits its hold and then creates the booking record in another transaction. A swap that commits between the two leaves a live record without its hold, and the sweep, which starts from holds, does not find it.
- `TSCH2-07b-3`: a tenant without a live `schedule_settings` row at the moment of the lock gives the swap nothing to lock. A first binding and a booking between the swap's two deletes could still leave a hold behind.
- `TSCH2-07b-4`: the full verify took 1,371 s, over the gate's 1,000 s.
