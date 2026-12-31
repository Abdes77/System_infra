# TPREP1S07 review: Files a module holds

One fault found in the sweep, repaired with a test. The code changed after the builder's full verify, and I did not repeat that verify: `tprep1-checks.mjs report TPREP1S07` now exits 1 ("the code is not the one the full verify saw"), so all eleven parts have to run again.

## Found and changed

1. **A file a module let go could lose its row to the sweep while its bytes stayed for good (moderate: it breaks "nothing is left after an erasure").**
   - `DETACHED` in `packages/server/src/jobs/file-jobs.ts` did not ask for a record. A `clean` file let go more than 30 days ago that `released` could not remove in that run (the store refused) was met by `detached` in the same run. That rule sets `deleted_at` before it removes the bytes. If the store still refused, no later rule would look at the file again.
   - It takes a store that refuses in a run more than 30 days after the release, for example after the sweep or the store was down that long. The builder's report says "A file a module let go never takes that path"; that was not so.
   - Changed: `DETACHED` asks for `record_id is not null`. A record's file always has one, so nothing changes for those.
   - Test added in `packages/server/test/files/sweep-job.test.ts`: "a file let go more than 30 days ago keeps its row open too while the store cannot remove its object". Red without the change, green with it.

## The points of the hand-over

- **The upload link and `last_look`: sound, with the limits the report names.**
  - `created_at` is the start of the upload, or later where an attach moves it (`kept-files/attach.ts`, `print/outputs.ts`), so the hour never ends before the link does. No link is signed again for an old row.
  - Each file is looked at once; a store that refuses leaves it for the next run.
  - It is not "at once": bytes put back stay in the private bucket until the first daily sweep after the hour, about a day at most when the sweep runs daily and the store accepts the removal. I find that enough for acceptance point 7, because the brief itself removes bytes "at the next sweep".
  - No real S3 bucket was tried, by the builder or by me. From the code: the signed PUT carries `If-None-Match: *`, so it can write only once the object is gone, which is the case the rule covers.
- **`packages/server/src/jobs/print-outputs-cleanup.ts`, outside "Owns": justified.** Without `attached_at is null` the cleanup would take a module's file back and remove its bytes. Both its read and its update ask for it. `attachUndo` and `takeBack` need no change: they ask for the uploader, which a taken file no longer has.
- **Clauses 1.8 and 6.8: correct and complete.** They say what the code does. Every place in `packages/*/src` that sets `attached_at` or `detached_at` of `file_objects` was read; before this step none left `attached_at` without a record. The record line names both clauses and the reason, and its hash matches.

## Frozen contract file changed by the step

- `docs/contracts/records.md`, clauses 1.8 and 6.8. I did not change it. Nothing under `packages/*/test/contract/**` was changed, by the step or by me.

## Checked, no change

- **`take.ts`**: tenant, kind, status, uploader and the three empty columns stand in the update itself; all or none; an id named twice refused; one code for every reason; files locked by id, after the holder's own rows; no table of a module named.
- **The claim, `claimable`, `files.pending`, `files.info`, `files.download`, the assistant's files**: none reaches a file a module holds or let go. The website chat completes only files of its own session, so it cannot complete a `heldFile`, which also has no uploader.
- **The scan and the sweep**: `HELD` stands in all five places. Each update asks its condition again, so a take or a release in between is respected. A cut-off run is made good by the next.
- **Tests**: the refusals are compared with the whole row; the two meetings really wait for the lock; no existing assertion was changed.
- No secret, no stub, no copied file, no dependency.

## Left as it is

- **A print output whose attach stopped half-way and whose file a module then took**: the person who made it can still download it as their own print until it expires or the bytes are gone. It needs a crash between two steps, and it is that person's own file.
- **`unattached` and `detached` files of people and records** whose removal fails after `deleted_at` stay in the bucket. This is the known limit in `docs/ARCHITECTURE.md`, older than this step.

## Commands I ran

- `node autobuild/steps/tprep1-checks.mjs report TPREP1S07` before my change: exit 0. After it: exit 1, as said above.
- `pnpm test packages/server/test/files/sweep-job.test.ts`: with the fault 1 failed and 11 passed; repaired, 12 passed.
- `tprep1-checks.mjs both` on the final code with the builder's list of paths and `node tools/checks/frozen.mjs`: exit 0. Tests: 264 files passed and 1 skipped, 11,718 tests passed and 1 skipped, in 876 s; typecheck, lint, check and frozen exit 0.
- No whole verify (`TPREP1-common.md`, "For the reviewer"). `tools/test/count-baseline.json` does not hold the new case yet.

I added the line of this step to `autobuild/FABLE_OWED.md`: the review on Fable is still owed.
