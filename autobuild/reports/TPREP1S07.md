STATUS: DONE

TPREP1S07 "Files a module holds". The draft `autobuild/failed/TPREP1S07-ahead.patch` was applied as the brief says, read against the brief and run for the first time. Its code needed no repair. I added the rule `last_look` (the point left open), its test, the documents and the contract hash. The merge conflict in `docs/DECISIONS.md` was solved by keeping both sides.

Verify: exit 0 in 5425 s

Test tenants: before 2, after 2

Red run: prune, run 1, exit 1, tree af820eee6ba8a0f1: .tmp/TPREP1S07-verify/prune.1.log

Red run: test-7, run 2, exit 1, tree af820eee6ba8a0f1: packages/server/test/scim/harden.test.ts > the token > T12E harden 10: bad tokens on one workspace's host do not delay another's deactivations

The readings above are of 31 December 2026, in the container of chain F: the logs of the builder's own full verify were lost with the old container, and the gate reads them, so all eleven parts ran again on the same code (tree af820eee6ba8a0f1). The red prune: the test database was new and had no tables yet; one test file was run to set it up. The red test of part 7 is main's, not of this step (nothing of `scim/` differs from main): alone it passed once (16 tests), then part 7 passed. Its cause is not found; it goes to the keeper.

The builder's own full verify (30 December, exit 0 in 5584 s, tenants 472 before and after): no part was red. Typecheck took 1 s in it (cache of turbo). Before it, a first `both` was cut off by my own time limit of 595 s and gave no result; the same command, less `packages/server/test/jobs`, then ran to its end in the background.

## The upload link that still works: what is guaranteed

An upload link works for 10 minutes, and once its object is removed the store takes the bytes again. `files.sweep` now has the rule `last_look`: a file of kind `attachment` whose `deleted_at` is less than an hour after `created_at` is removed from the store once more, by the first run more than an hour after `created_at`; `deleted_at` then moves to that moment, which marks the file as looked at. No new column, no migration.

- **Guaranteed:** a released file loses its bytes at the next sweep. Bytes put back through the link go at the first daily sweep after that hour, so normally within about 25 hours of the start of the upload. After that no link of the file works. If the store refuses the removal, the run fails visibly and the next one tries again.
- **Not guaranteed:** that the bytes are gone the moment something is erased. Until the sweep they can be in the private bucket; no procedure serves them.
- **Assumed:** an upload begun within the 10 minutes has ended within the hour.
- The rule also covers infected files, where the same hole was a known limit in `docs/ARCHITECTURE.md` 24.15.
- Still a known limit, not changed: when the store fails to remove an `unattached` or `detached` file after `deleted_at` was set, no later sweep removes it. A file a module let go never takes that path.

Proof: `sweep-job.test.ts`, "bytes an upload link put back after they were removed go once the link has ended, and it looks once" (a released and an infected file, a young one not yet looked at, a store that refuses, no second look). The test puts the bytes back with `store.write`, not through a signed link.

## Done when

- **The step's tests.** `node autobuild/steps/tprep1-checks.mjs both 'pnpm test packages/server/test/files packages/server/test/kept-files packages/server/test/inbox packages/server/test/assistant packages/server/test/assistant-files packages/records/test/attachments packages/server/test/isolation/jobs.test.ts packages/server/test/isolation/kept-files.test.ts packages/server/test/print packages/server/test/usage-sweep packages/server/test/intake packages/records/test/contract' 'node tools/checks/frozen.mjs'`: exit 0 in 902 s, 264 files passed and 1 skipped, 11,717 tests passed and 1 skipped; typecheck, lint, check and frozen exit 0.
- **What `takeFiles` refuses; two at once; a file handed to the assistant.** `take.test.ts`, "refuses every other file with one code, and takes nothing of the call" (14 cases, a file of another company, an id named twice), "two at once: the second waits and finds it held", "takes a file the person handed to the assistant, whose sweep then leaves the file alone".
- **A save with a held or released file is `unknown_file`.** `take.test.ts`, "no save claims it, by the person who uploaded it or by the system, held or let go"; `packages/records/test/attachments/attachments.test.ts`, on both storages. The message: `inbox/media.test.ts`, "attaches the clean file at the first try when a module took another file of the message: that one is a note".
- **A take and a save at the same moment.** `take.test.ts`, "a take and a save of one file at the same moment: the first has it, the second is refused", in both orders; the second really waits for the lock of the first.
- **The sweep and the scan.** `sweep-job.test.ts`, "a file a module holds is left alone …" and "a file a module let go loses its bytes at the next run, whatever its status …" (also one whose bytes were never written); `scan-job.test.ts`, two tests; `take.test.ts`, "a run killed before or after the bytes leaves nothing the sweep does not find".
- **The bundle of `take.ts`.** `take.test.ts`, "bundles without better-auth, auth/, billing/ or procedures/".
- **`files.download`, `files.info`, `files.pending`.** `files/attachments.test.ts`, "a file a module holds is as unknown as an id of nothing …".
- **`node tools/checks/frozen.mjs`; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.** Exit 0, the last three also as parts of the full verify.

**The tests fail without the code.** Nine faults, put in one at a time and taken out again; each turned at least one test red: `HELD` as a record alone; no rule `released`; no rule `last_look`; `last_look` without waiting for the end of the link; the claim without `attached_at is null`; `claimable` without it; `takeFiles` without the uploader; `takeFiles` without `detached_at is null`; the print cleanup without `attached_at is null`.

A record that lets a file go keeps `record_id` (`claimFiles` and `detachFiles` set only `detached_at`), so `released` never meets a file of a record.

Count baseline: compared first (exit 0, tests only added), then written: 3813 files, 173,072 tests, 92 skipped.

## Frozen file changed

- `docs/contracts/records.md`, clauses **1.8** and **6.8**; record line at the end of `docs/DECISIONS.md`, hash in `tools/contract-frozen.json`. Nothing under `packages/*/test/contract/**` changed, and `packages/records/test/contract` passes.

## Decisions

Decision: `by` is a user id, or `{ holder, id }` for what one thing of a registered holder has. The holder gives its files up in its own rows before the file rows are locked, so "in the same update" is one transaction with two statements. The design gives no form for `registerFileHolder`; this one is ours.
Decision: an id named twice is refused; `releaseFiles` answers a count; `heldFileStored` is `unknown_file` when the file was let go meanwhile, and the caller then removes the bytes it wrote.
Decision: a released file loses its bytes first and gets `deleted_at` after; the rule `released` runs first.
Decision: `last_look` moves `deleted_at`, so for such a file it says when its bytes were removed for the last time.
Decision: `HELD` still counts a file its record let go, because its 30 days are the rule `DETACHED`; a module's file stops being held when it is let go.

Deviations:
- Outside "Owns": `packages/server/src/jobs/print-outputs-cleanup.ts`. Its undo of a stopped attach would have made a file a module took a print output again and removed its bytes. It now asks for an empty `attached_at`, with a test in `print/cleanup.test.ts`.
- Outside "Owns": a comment in `packages/server/src/files/system-file.ts`; the sweep and file texts of `docs/ARCHITECTURE.md`; tests in `files/attachments.test.ts` and `files/jobs-support.ts`. No existing assertion was changed.
- `EXPIRED` and `SCAN_TIMED_OUT` also ask for an empty `deleted_at`, so a swept file is not reported again.
- `git apply --3way` left changes in the git index, and I ran `git add docs/DECISIONS.md` to end the conflict. Nothing was committed.
- Existing code (rule 14): no search; the step is about our own file rows only.

Skipped: none. No live check belongs to this step; the behaviour of a real S3 bucket was not tried.
